#!/usr/bin/env python3
"""Validador del contrato de datos de miniaturas.

Usa solo la biblioteca estándar. Comprueba los JSON Schema del contrato y las
referencias: pinturas del inventario de la solicitud, zonas, vistas disponibles
y coherencia entre solicitud y respuesta.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from typing import Any


ID_RE = re.compile(r"^[a-z0-9-]{3,64}$")
COLOR_RE = re.compile(r"^#[0-9a-f]{6}$")
FECHA_RE = re.compile(
    r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$"
)
FOTO_RE = re.compile(r"^fotos/[a-z0-9-]{3,64}\.jpg$")

TIPOS_DOC = ("inventario", "proyecto", "solicitud", "respuesta", "paleta")


class ErrorValidacion(Exception):
    def __init__(self, errores: list[str]):
        self.errores = errores
        super().__init__("\n".join(errores))


def raiz_por_defecto() -> str:
    aqui = os.path.dirname(os.path.abspath(__file__))
    candidatas = [
        os.path.dirname(aqui),
        aqui,
        os.getcwd(),
    ]
    for ruta in candidatas:
        if os.path.isdir(os.path.join(ruta, "esquemas")):
            return ruta
    return os.path.dirname(aqui)


def cargar_json(ruta: str) -> Any:
    try:
        with open(ruta, encoding="utf-8") as fh:
            return json.load(fh)
    except FileNotFoundError:
        raise ErrorValidacion([f"No se encuentra el archivo «{ruta}»."])
    except json.JSONDecodeError as exc:
        raise ErrorValidacion(
            [f"El archivo «{ruta}» no es JSON válido: {exc.msg} (línea {exc.lineno})."]
        )
    except OSError as exc:
        raise ErrorValidacion([f"No se pudo leer «{ruta}»: {exc}."])


def _es_tipo(valor: Any, tipo: str) -> bool:
    if tipo == "object":
        return isinstance(valor, dict)
    if tipo == "array":
        return isinstance(valor, list)
    if tipo == "string":
        return isinstance(valor, str)
    if tipo == "boolean":
        return isinstance(valor, bool)
    if tipo == "integer":
        return isinstance(valor, int) and not isinstance(valor, bool)
    if tipo == "number":
        return isinstance(valor, (int, float)) and not isinstance(valor, bool)
    if tipo == "null":
        return valor is None
    return False


def _nombre_tipo(valor: Any) -> str:
    if valor is None:
        return "nulo"
    if isinstance(valor, bool):
        return "booleano"
    if isinstance(valor, int):
        return "entero"
    if isinstance(valor, float):
        return "número"
    if isinstance(valor, str):
        return "texto"
    if isinstance(valor, list):
        return "lista"
    if isinstance(valor, dict):
        return "objeto"
    return type(valor).__name__


class ValidadorEsquema:
    def __init__(self, directorio_esquemas: str):
        self.directorio = directorio_esquemas
        self._cache: dict[str, Any] = {}

    def cargar(self, nombre: str) -> Any:
        if nombre not in self._cache:
            ruta = os.path.join(self.directorio, nombre)
            if not os.path.isfile(ruta):
                raise ErrorValidacion(
                    [f"No se encuentra el esquema «{nombre}» en {self.directorio}."]
                )
            with open(ruta, encoding="utf-8") as fh:
                self._cache[nombre] = json.load(fh)
        return self._cache[nombre]

    def resolver(self, ref: str, esquema_actual: str) -> tuple[Any, str]:
        if ref.startswith("#/"):
            documento = self.cargar(esquema_actual)
            destino = documento
            for parte in ref[2:].split("/"):
                destino = destino[parte]
            return destino, esquema_actual
        if "#" in ref:
            archivo, fragmento = ref.split("#", 1)
            archivo = archivo or esquema_actual
            documento = self.cargar(archivo)
            destino = documento
            if fragmento.startswith("/"):
                for parte in fragmento[1:].split("/"):
                    destino = destino[parte]
            return destino, archivo
        return self.cargar(ref), ref

    def validar(self, instancia: Any, esquema: Any, ruta: str, archivo: str) -> list[str]:
        errores: list[str] = []
        if esquema is True:
            return errores
        if esquema is False:
            return [f"{ruta}: valor no permitido."]
        if not isinstance(esquema, dict):
            return errores

        if "$ref" in esquema:
            destino, archivo_ref = self.resolver(esquema["$ref"], archivo)
            return self.validar(instancia, destino, ruta, archivo_ref)

        if "const" in esquema and instancia != esquema["const"]:
            errores.append(
                f"{ruta}: se esperaba el valor {json.dumps(esquema['const'], ensure_ascii=False)} "
                f"y se recibió {json.dumps(instancia, ensure_ascii=False)}."
            )

        if "enum" in esquema and instancia not in esquema["enum"]:
            permitidos = ", ".join(json.dumps(v, ensure_ascii=False) for v in esquema["enum"])
            errores.append(
                f"{ruta}: valor {json.dumps(instancia, ensure_ascii=False)} no admitido. "
                f"Valores válidos: {permitidos}."
            )

        if "type" in esquema:
            tipos = esquema["type"] if isinstance(esquema["type"], list) else [esquema["type"]]
            if not any(_es_tipo(instancia, t) for t in tipos):
                esperado = " o ".join(tipos)
                errores.append(
                    f"{ruta}: se esperaba {esperado} y se recibió {_nombre_tipo(instancia)}."
                )
                return errores

        if "oneOf" in esquema:
            errores.extend(self._one_of(instancia, esquema["oneOf"], ruta, archivo))

        if "anyOf" in esquema:
            if not any(
                not self.validar(instancia, sub, ruta, archivo) for sub in esquema["anyOf"]
            ):
                errores.append(f"{ruta}: no coincide con ninguna de las formas admitidas.")

        if "allOf" in esquema:
            for sub in esquema["allOf"]:
                errores.extend(self.validar(instancia, sub, ruta, archivo))

        if isinstance(instancia, dict):
            errores.extend(self._objeto(instancia, esquema, ruta, archivo))
        elif isinstance(instancia, list):
            errores.extend(self._lista(instancia, esquema, ruta, archivo))
        elif isinstance(instancia, str):
            errores.extend(self._texto(instancia, esquema, ruta))
        elif isinstance(instancia, (int, float)) and not isinstance(instancia, bool):
            errores.extend(self._numero(instancia, esquema, ruta))

        if "not" in esquema and not self.validar(instancia, esquema["not"], ruta, archivo):
            errores.append(f"{ruta}: el valor no está permitido.")

        return errores

    def _one_of(self, instancia: Any, ramas: list[Any], ruta: str, archivo: str) -> list[str]:
        resultados = [self.validar(instancia, rama, ruta, archivo) for rama in ramas]
        validas = [i for i, errs in enumerate(resultados) if not errs]
        if len(validas) == 1:
            return []
        if len(validas) > 1:
            return [f"{ruta}: coincide con más de una forma admitida."]

        if isinstance(instancia, dict) and "tipo" in instancia:
            tipo = instancia.get("tipo")
            estado = instancia.get("estado")
            for i, rama in enumerate(ramas):
                destino = rama
                archivo_rama = archivo
                if isinstance(rama, dict) and "$ref" in rama:
                    destino, archivo_rama = self.resolver(rama["$ref"], archivo)
                props = destino.get("properties", {}) if isinstance(destino, dict) else {}
                tipo_esq = props.get("tipo", {})
                estado_esq = props.get("estado", {})
                tipo_ok = tipo_esq.get("const") == tipo or tipo in tipo_esq.get("enum", [])
                estado_ok = True
                if estado is not None and estado_esq:
                    estado_ok = estado_esq.get("const") == estado or estado in estado_esq.get(
                        "enum", []
                    )
                if tipo_ok and estado_ok:
                    return resultados[i]

        if isinstance(instancia, dict) and "partes" in instancia:
            partes = instancia.get("partes")
            if isinstance(partes, list) and len(partes) == 0:
                return [
                    f"{ruta}: si «partes» está vacío, hacen falta «resultado» "
                    f"(color objetivo) y «nota» (qué color hace falta)."
                ]

        detalle = resultados[0][:4] if resultados else []
        extra = f" Detalle: {detalle[0]}" if detalle else ""
        return [f"{ruta}: no coincide con ninguna forma admitida del contrato.{extra}"]

    def _objeto(self, instancia: dict, esquema: dict, ruta: str, archivo: str) -> list[str]:
        errores: list[str] = []
        props = esquema.get("properties", {})
        requeridos = esquema.get("required", [])
        for clave in requeridos:
            if clave not in instancia:
                errores.append(f"{ruta}: falta el campo obligatorio «{clave}».")

        adicional = esquema.get("additionalProperties", True)
        nombres = esquema.get("propertyNames")
        for clave, valor in instancia.items():
            hijo = f"{ruta}.{clave}" if ruta else clave
            if nombres is not None:
                errores.extend(self.validar(clave, nombres, f"{ruta}[clave]", archivo))
            if clave in props:
                errores.extend(self.validar(valor, props[clave], hijo, archivo))
            elif adicional is False:
                errores.append(f"{ruta}: campo desconocido «{clave}».")
            elif isinstance(adicional, dict):
                errores.extend(self.validar(valor, adicional, hijo, archivo))
        return errores

    def _lista(self, instancia: list, esquema: dict, ruta: str, archivo: str) -> list[str]:
        errores: list[str] = []
        if "minItems" in esquema and len(instancia) < esquema["minItems"]:
            errores.append(
                f"{ruta}: hacen falta al menos {esquema['minItems']} elementos "
                f"y hay {len(instancia)}."
            )
        if "maxItems" in esquema and len(instancia) > esquema["maxItems"]:
            errores.append(
                f"{ruta}: se admiten como máximo {esquema['maxItems']} elementos "
                f"y hay {len(instancia)}."
            )
        items = esquema.get("items")
        if items is not None:
            for i, valor in enumerate(instancia):
                errores.extend(self.validar(valor, items, f"{ruta}[{i}]", archivo))
        return errores

    def _texto(self, instancia: str, esquema: dict, ruta: str) -> list[str]:
        errores: list[str] = []
        if "minLength" in esquema and len(instancia) < esquema["minLength"]:
            errores.append(
                f"{ruta}: el texto es demasiado corto (mínimo {esquema['minLength']})."
            )
        if "maxLength" in esquema and len(instancia) > esquema["maxLength"]:
            errores.append(
                f"{ruta}: el texto es demasiado largo (máximo {esquema['maxLength']})."
            )
        if "pattern" in esquema and re.search(esquema["pattern"], instancia) is None:
            errores.append(
                f"{ruta}: el valor «{instancia}» no cumple el formato exigido."
            )
        return errores

    def _numero(self, instancia: float, esquema: dict, ruta: str) -> list[str]:
        errores: list[str] = []
        if "minimum" in esquema and instancia < esquema["minimum"]:
            errores.append(
                f"{ruta}: {instancia} es menor que el mínimo {esquema['minimum']}."
            )
        if "maximum" in esquema and instancia > esquema["maximum"]:
            errores.append(
                f"{ruta}: {instancia} es mayor que el máximo {esquema['maximum']}."
            )
        if "exclusiveMinimum" in esquema and instancia <= esquema["exclusiveMinimum"]:
            errores.append(
                f"{ruta}: {instancia} debe ser mayor que {esquema['exclusiveMinimum']}."
            )
        if "exclusiveMaximum" in esquema and instancia >= esquema["exclusiveMaximum"]:
            errores.append(
                f"{ruta}: {instancia} debe ser menor que {esquema['exclusiveMaximum']}."
            )
        return errores


def detectar_tipo(ruta: str, datos: Any) -> str | None:
    nombre = os.path.basename(ruta)
    padre = os.path.basename(os.path.dirname(os.path.abspath(ruta)))
    if nombre == "inventario.json":
        return "inventario"
    if nombre == "paleta.json":
        return "paleta"
    if padre == "proyectos":
        return "proyecto"
    if padre == "solicitudes":
        return "solicitud"
    if padre == "respuestas":
        return "respuesta"
    if isinstance(datos, dict):
        if "pinturas" in datos and "actualizado" in datos and "id" not in datos:
            return "inventario"
        if "solicitud_id" in datos and "estado" in datos:
            return "respuesta"
        if "rampas" in datos and "ideas" in datos and "inventario_actualizado" in datos:
            return "paleta"
        if "tipo" in datos and datos.get("tipo") in ("pinturas", "guia", "paleta") and "creada" in datos:
            return "solicitud"
        if "pasos_hechos" in datos and "fotos" in datos:
            return "proyecto"
    return None


def ids_inventario(solicitud: dict) -> set[str]:
    ids = set()
    for pintura in solicitud.get("inventario") or []:
        if isinstance(pintura, dict) and isinstance(pintura.get("id"), str):
            ids.add(pintura["id"])
    return ids


def vistas_solicitud(solicitud: dict) -> set[str]:
    tipo = solicitud.get("tipo")
    if tipo == "guia":
        fotos = solicitud.get("fotos") or {}
        vistas = set()
        if isinstance(fotos, dict):
            if fotos.get("frontal"):
                vistas.add("frontal")
            if fotos.get("trasera"):
                vistas.add("trasera")
        return vistas
    if tipo == "pinturas":
        return {"frontal", "trasera"}
    return set()


def fotos_solicitud(solicitud: dict) -> set[str]:
    fotos = solicitud.get("fotos")
    if isinstance(fotos, list):
        return {f for f in fotos if isinstance(f, str)}
    if isinstance(fotos, dict):
        return {v for v in fotos.values() if isinstance(v, str)}
    return set()


def _ids_unicos(elementos: list, campo: str, ruta: str, errores: list[str]) -> set[str]:
    vistos: set[str] = set()
    for i, elem in enumerate(elementos):
        if not isinstance(elem, dict):
            continue
        valor = elem.get(campo)
        if not isinstance(valor, str):
            continue
        if valor in vistos:
            errores.append(f"{ruta}[{i}].{campo}: el identificador «{valor}» está repetido.")
        vistos.add(valor)
    return vistos


def _comprobar_vista(vista: Any, disponibles: set[str], ruta: str, errores: list[str]) -> None:
    if not isinstance(vista, str):
        return
    if vista not in disponibles:
        lista = ", ".join(sorted(disponibles)) or "ninguna"
        errores.append(
            f"{ruta}: la vista «{vista}» no está disponible. Vistas de la solicitud: {lista}."
        )


def _comprobar_formas(
    formas: Any, disponibles: set[str], ruta: str, errores: list[str]
) -> None:
    if not isinstance(formas, list):
        return
    for i, forma in enumerate(formas):
        if isinstance(forma, dict):
            _comprobar_vista(forma.get("vista"), disponibles, f"{ruta}[{i}].vista", errores)


def _comprobar_zonas(
    zonas: Any, disponibles: set[str], ruta: str, errores: list[str]
) -> set[str]:
    ids: set[str] = set()
    if not isinstance(zonas, list):
        return ids
    ids = _ids_unicos(zonas, "id", ruta, errores)
    for i, zona in enumerate(zonas):
        if isinstance(zona, dict):
            _comprobar_formas(zona.get("formas"), disponibles, f"{ruta}[{i}].formas", errores)
    return ids


def comprobar_inventario(datos: dict) -> list[str]:
    errores: list[str] = []
    pinturas = datos.get("pinturas")
    if isinstance(pinturas, list):
        _ids_unicos(pinturas, "id", "pinturas", errores)
    return errores


def _en_carpeta_contrato(ruta_archivo: str | None, carpeta: str) -> bool:
    if not ruta_archivo:
        return False
    padre = os.path.basename(os.path.dirname(os.path.abspath(ruta_archivo)))
    return padre == carpeta


def comprobar_proyecto(datos: dict, ruta_archivo: str | None = None) -> list[str]:
    errores: list[str] = []
    if _en_carpeta_contrato(ruta_archivo, "proyectos"):
        nombre = os.path.splitext(os.path.basename(ruta_archivo))[0]
        if datos.get("id") != nombre:
            errores.append(
                f"id: el identificador «{datos.get('id')}» no coincide con el archivo «{nombre}»."
            )
    fotos = datos.get("fotos") if isinstance(datos.get("fotos"), dict) else {}
    disponibles = set()
    if fotos.get("frontal"):
        disponibles.add("frontal")
    if fotos.get("trasera"):
        disponibles.add("trasera")
    ajustes = datos.get("ajustes_zonas")
    if isinstance(ajustes, dict):
        for zona_id, ajuste in ajustes.items():
            if isinstance(ajuste, dict) and "formas" in ajuste:
                _comprobar_formas(
                    ajuste.get("formas"),
                    disponibles,
                    f"ajustes_zonas.{zona_id}.formas",
                    errores,
                )
    return errores


def comprobar_solicitud(datos: dict, ruta_archivo: str | None = None) -> list[str]:
    errores: list[str] = []
    if _en_carpeta_contrato(ruta_archivo, "solicitudes"):
        nombre = os.path.splitext(os.path.basename(ruta_archivo))[0]
        if datos.get("id") != nombre:
            errores.append(
                f"id: el identificador «{datos.get('id')}» no coincide con el archivo «{nombre}»."
            )
    inventario = datos.get("inventario")
    if isinstance(inventario, list):
        _ids_unicos(inventario, "id", "inventario", errores)

    tipo = datos.get("tipo")
    if tipo == "pinturas":
        fotos = datos.get("fotos")
        if isinstance(fotos, list) and len(fotos) != len(set(fotos)):
            errores.append("fotos: hay rutas de foto repetidas.")
    elif tipo == "guia":
        disponibles = vistas_solicitud(datos)
        fotos = datos.get("fotos") if isinstance(datos.get("fotos"), dict) else {}
        if fotos.get("frontal") and fotos.get("trasera") and fotos["frontal"] == fotos["trasera"]:
            errores.append("fotos: la foto frontal y la trasera no pueden ser la misma ruta.")
        foco = datos.get("foco")
        if isinstance(foco, dict):
            _comprobar_vista(foco.get("vista"), disponibles, "foco.vista", errores)
        marcas = datos.get("marcas")
        if isinstance(marcas, list):
            for i, marca in enumerate(marcas):
                if isinstance(marca, dict):
                    _comprobar_vista(marca.get("vista"), disponibles, f"marcas[{i}].vista", errores)
        if "zonas_corregidas" in datos:
            _comprobar_zonas(
                datos.get("zonas_corregidas"), disponibles, "zonas_corregidas", errores
            )
        if datos.get("revision_de") and datos.get("revision_de") == datos.get("id"):
            errores.append("revision_de: una solicitud no puede revisarse a sí misma.")
    return errores


def comprobar_respuesta(
    datos: dict,
    solicitud: dict | None,
    ruta_archivo: str | None = None,
) -> list[str]:
    errores: list[str] = []
    if _en_carpeta_contrato(ruta_archivo, "respuestas"):
        nombre = os.path.splitext(os.path.basename(ruta_archivo))[0]
        if datos.get("solicitud_id") != nombre:
            errores.append(
                f"solicitud_id: «{datos.get('solicitud_id')}» no coincide con el archivo «{nombre}»."
            )

    if solicitud is None:
        errores.append(
            "Hace falta la solicitud correspondiente para comprobar inventario, zonas, "
            "vistas y coherencia."
        )
        return errores

    if datos.get("solicitud_id") != solicitud.get("id"):
        errores.append(
            f"solicitud_id: la respuesta apunta a «{datos.get('solicitud_id')}» "
            f"y la solicitud es «{solicitud.get('id')}»."
        )
    if datos.get("tipo") != solicitud.get("tipo"):
        errores.append(
            f"tipo: la respuesta es «{datos.get('tipo')}» y la solicitud es «{solicitud.get('tipo')}»."
        )

    if datos.get("estado") == "error":
        extras = [
            clave
            for clave in datos
            if clave
            not in {"schema_version", "solicitud_id", "tipo", "creada", "estado", "mensaje"}
        ]
        for clave in extras:
            errores.append(
                f"Con estado «error» no se admite el campo «{clave}»; solo el mensaje."
            )
        return errores

    inventario = ids_inventario(solicitud)
    disponibles = vistas_solicitud(solicitud)
    fotos = fotos_solicitud(solicitud)

    if datos.get("tipo") == "pinturas":
        pinturas = datos.get("pinturas")
        if isinstance(pinturas, list):
            for i, pintura in enumerate(pinturas):
                if not isinstance(pintura, dict):
                    continue
                dup = pintura.get("duplicada_de")
                if isinstance(dup, str) and dup not in inventario:
                    errores.append(
                        f"pinturas[{i}].duplicada_de: la pintura «{dup}» no está en el "
                        f"inventario de la solicitud."
                    )
                foto = pintura.get("foto")
                if isinstance(foto, str) and foto not in fotos:
                    errores.append(
                        f"pinturas[{i}].foto: la ruta «{foto}» no está entre las fotos de la solicitud."
                    )
                if "punto" in pintura and "foto" not in pintura:
                    errores.append(
                        f"pinturas[{i}]: si hay «punto», hace falta «foto» para situarlo."
                    )
        return errores

    if datos.get("tipo") == "guia":
        zona_ids = _comprobar_zonas(datos.get("zonas"), disponibles, "zonas", errores)
        foco = datos.get("foco")
        if isinstance(foco, dict):
            _comprobar_vista(foco.get("vista"), disponibles, "foco.vista", errores)
        mapa = datos.get("mapa_luz")
        if isinstance(mapa, dict):
            _comprobar_formas(mapa.get("luces"), disponibles, "mapa_luz.luces", errores)
            _comprobar_formas(mapa.get("sombras"), disponibles, "mapa_luz.sombras", errores)
        pasos = datos.get("pasos")
        if isinstance(pasos, list):
            _ids_unicos(pasos, "id", "pasos", errores)
            for i, paso in enumerate(pasos):
                if not isinstance(paso, dict):
                    continue
                zonas_paso = paso.get("zonas")
                if isinstance(zonas_paso, list):
                    for j, zona_id in enumerate(zonas_paso):
                        if isinstance(zona_id, str) and zona_id not in zona_ids:
                            errores.append(
                                f"pasos[{i}].zonas[{j}]: la zona «{zona_id}» no existe en la respuesta."
                            )
                usos = paso.get("pinturas")
                if isinstance(usos, list):
                    for j, uso in enumerate(usos):
                        if not isinstance(uso, dict):
                            continue
                        partes = uso.get("partes")
                        if not isinstance(partes, list):
                            continue
                        if len(partes) == 0:
                            if "resultado" not in uso or "nota" not in uso:
                                errores.append(
                                    f"pasos[{i}].pinturas[{j}]: «partes» vacío solo se admite "
                                    f"con «resultado» (color objetivo) y «nota» (qué color hace falta)."
                                )
                        elif len(partes) > 2:
                            errores.append(
                                f"pasos[{i}].pinturas[{j}].partes: se admite 1 pintura o 2 para una mezcla."
                            )
                        for k, parte in enumerate(partes):
                            if not isinstance(parte, dict):
                                continue
                            pid = parte.get("pintura_id")
                            if isinstance(pid, str) and pid not in inventario:
                                errores.append(
                                    f"pasos[{i}].pinturas[{j}].partes[{k}].pintura_id: "
                                    f"la pintura «{pid}» no está en el inventario de la solicitud."
                                )
        if solicitud.get("tipo") == "guia":
            fotos_sol = solicitud.get("fotos") if isinstance(solicitud.get("fotos"), dict) else {}
            if datos.get("foco") and not solicitud.get("foco"):
                # La respuesta puede declarar un foco aunque la solicitud no lo pidiera.
                pass
            if isinstance(datos.get("foco"), dict) and not fotos_sol.get("frontal"):
                errores.append("foco: la solicitud no tiene foto frontal.")
    return errores


def esquema_de(tipo: str) -> str:
    return {
        "inventario": "inventario.schema.json",
        "proyecto": "proyecto.schema.json",
        "solicitud": "solicitud.schema.json",
        "respuesta": "respuesta.schema.json",
        "paleta": "paleta.schema.json",
    }[tipo]


def validar_datos(
    datos: Any,
    tipo: str,
    *,
    raiz: str | None = None,
    ruta_archivo: str | None = None,
    solicitud: dict | None = None,
) -> list[str]:
    raiz = raiz or raiz_por_defecto()
    motor = ValidadorEsquema(os.path.join(raiz, "esquemas"))
    if tipo not in TIPOS_DOC:
        return [f"Tipo de documento desconocido: «{tipo}»."]
    esquema = motor.cargar(esquema_de(tipo))
    errores = motor.validar(datos, esquema, tipo, esquema_de(tipo))
    if not isinstance(datos, dict):
        return errores or [f"{tipo}: se esperaba un objeto JSON."]

    if tipo == "inventario":
        errores.extend(comprobar_inventario(datos))
    elif tipo == "proyecto":
        errores.extend(comprobar_proyecto(datos, ruta_archivo))
    elif tipo == "solicitud":
        errores.extend(comprobar_solicitud(datos, ruta_archivo))
    elif tipo == "respuesta":
        errores.extend(comprobar_respuesta(datos, solicitud, ruta_archivo))
    return errores


def buscar_solicitud_para_respuesta(
    ruta_respuesta: str, datos: dict, raiz: str, solicitud_explicita: str | None
) -> dict | None:
    if solicitud_explicita:
        cargada = cargar_json(solicitud_explicita)
        if isinstance(cargada, dict):
            return cargada
        return None
    candidatas = []
    sid = datos.get("solicitud_id")
    if isinstance(sid, str):
        candidatas.append(os.path.join(raiz, "solicitudes", f"{sid}.json"))
        carpeta = os.path.dirname(os.path.abspath(ruta_respuesta))
        candidatas.append(os.path.join(carpeta, "solicitud.json"))
        candidatas.append(os.path.join(os.path.dirname(carpeta), "solicitud.json"))
        candidatas.append(os.path.join(carpeta, f"{sid}.json"))
    carpeta_respuesta = os.path.dirname(os.path.abspath(ruta_respuesta))
    if os.path.isdir(carpeta_respuesta):
        for nombre in sorted(os.listdir(carpeta_respuesta)):
            if nombre.endswith(".json"):
                candidatas.append(os.path.join(carpeta_respuesta, nombre))
    vistos = set()
    for ruta in candidatas:
        if not ruta or ruta in vistos:
            continue
        vistos.add(ruta)
        if os.path.isfile(ruta):
            try:
                cargada = cargar_json(ruta)
            except ErrorValidacion:
                continue
            if (
                isinstance(cargada, dict)
                and cargada.get("id") == sid
                and cargada.get("tipo") in ("pinturas", "guia", "paleta")
                and "estado" not in cargada
            ):
                return cargada
    return None


def validar_archivo(
    ruta: str,
    *,
    tipo: str | None = None,
    raiz: str | None = None,
    solicitud_ruta: str | None = None,
) -> list[str]:
    raiz = raiz or raiz_por_defecto()
    datos = cargar_json(ruta)
    tipo = tipo or detectar_tipo(ruta, datos)
    if tipo is None:
        return [
            f"No se pudo determinar si «{ruta}» es inventario, proyecto, solicitud o respuesta."
        ]
    solicitud = None
    if tipo == "respuesta":
        if not isinstance(datos, dict):
            return validar_datos(datos, tipo, raiz=raiz, ruta_archivo=ruta)
        try:
            solicitud = buscar_solicitud_para_respuesta(ruta, datos, raiz, solicitud_ruta)
        except ErrorValidacion as exc:
            return exc.errores
        if solicitud_ruta and solicitud is None:
            return [f"No se encuentra la solicitud «{solicitud_ruta}»."]
    return validar_datos(
        datos, tipo, raiz=raiz, ruta_archivo=ruta, solicitud=solicitud
    )


def archivos_contrato(raiz: str) -> list[str]:
    rutas = []
    inventario = os.path.join(raiz, "inventario.json")
    if os.path.isfile(inventario):
        rutas.append(inventario)
    paleta = os.path.join(raiz, "paleta.json")
    if os.path.isfile(paleta):
        rutas.append(paleta)
    for carpeta in ("proyectos", "solicitudes", "respuestas"):
        directorio = os.path.join(raiz, carpeta)
        if not os.path.isdir(directorio):
            continue
        for nombre in sorted(os.listdir(directorio)):
            if nombre.endswith(".json"):
                rutas.append(os.path.join(directorio, nombre))
    return rutas


def imprimir_errores(ruta: str, errores: list[str]) -> None:
    print(f"Errores en {ruta}:", file=sys.stderr)
    for error in errores:
        print(f"  - {error}", file=sys.stderr)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Valida documentos del contrato de miniaturas."
    )
    parser.add_argument("archivos", nargs="*", help="Archivos JSON a validar")
    parser.add_argument(
        "--tipo",
        choices=TIPOS_DOC,
        help="Fuerza el tipo de documento si no se deduce de la ruta",
    )
    parser.add_argument(
        "--solicitud",
        help="Solicitud asociada al validar una respuesta",
    )
    parser.add_argument(
        "--raiz",
        default=None,
        help="Raíz del repo o carpeta que contiene esquemas/",
    )
    parser.add_argument(
        "--todo",
        action="store_true",
        help="Valida inventario, proyectos, solicitudes y respuestas del repo",
    )
    parser.add_argument(
        "--ejemplos",
        action="store_true",
        help="Valida los JSON de ejemplos/",
    )
    args = parser.parse_args(argv)
    raiz = os.path.abspath(args.raiz or raiz_por_defecto())

    trabajos: list[tuple[str, str | None]] = []
    if args.todo:
        for ruta in archivos_contrato(raiz):
            trabajos.append((ruta, None))
    if args.ejemplos:
        ejemplos = os.path.join(raiz, "ejemplos")
        if not os.path.isdir(ejemplos):
            print("No existe la carpeta ejemplos/.", file=sys.stderr)
            return 1
        for nombre in sorted(os.listdir(ejemplos)):
            if nombre.endswith(".json"):
                trabajos.append((os.path.join(ejemplos, nombre), None))
    for ruta in args.archivos:
        trabajos.append((ruta, args.solicitud))

    if not trabajos:
        parser.print_help()
        return 2

    fallos = 0
    for ruta, solicitud_ruta in trabajos:
        try:
            errores = validar_archivo(
                ruta,
                tipo=args.tipo,
                raiz=raiz,
                solicitud_ruta=solicitud_ruta or args.solicitud,
            )
        except ErrorValidacion as exc:
            errores = exc.errores
        if errores:
            imprimir_errores(ruta, errores)
            fallos += 1
        else:
            print(f"OK {ruta}")
    if fallos:
        print(f"{fallos} archivo(s) con errores.", file=sys.stderr)
        return 1
    print(f"{len(trabajos)} archivo(s) válidos.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
