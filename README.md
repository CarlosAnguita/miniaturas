# Miniaturas

PWA para guiar a un principiante a pintar miniaturas con las pinturas que ya tiene.

La clasificación de botes y las guías las genera un asistente externo, **Pincelín**. La app habla con él a través del repositorio privado [`CarlosAnguita/miniaturas-data`](https://github.com/CarlosAnguita/miniaturas-data). El contrato compartido está en [`contrato.md`](./contrato.md).

Publicación: [https://carlosanguita.github.io/miniaturas/](https://carlosanguita.github.io/miniaturas/)

## Uso

1. Crea un token fine-grained de GitHub con permiso **Contents** de lectura y escritura solo sobre `miniaturas-data`.
2. Pégalo una vez en cada dispositivo. El token se guarda solo ahí.
3. Fotografía los botes (cámara de la app o galería), confirma la clasificación y crea un proyecto con foto frontal. En el móvil, «Hacer foto» abre el visor a pantalla completa.
4. Espera a Pincelín (puede tardar unos minutos) y sigue la guía paso a paso.

Hay un **modo demo** sin token, con datos ficticios marcados como ejemplo.

## Desarrollo

```bash
npm ci
npm test
npm run build
npm run test:e2e
npm run dev
```

La app no incluye IA propia: solo muestra lo que devuelve Pincelín y trata todo el contenido recibido como texto.
