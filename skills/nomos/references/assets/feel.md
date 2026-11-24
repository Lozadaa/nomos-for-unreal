# Feel (More Mountains)

Qué resuelve: el «jugo» de un golpe o de un evento sin escribirlo a mano. Temblor de cámara, escala que rebota, aplastar y
estirar, congelar un instante, partículas y sonido, encadenados en un solo componente que se dispara con una llamada.
Úsalo antes de programar un temblor o un tween propio.

Nombres comprobados contra `Feel.unitypackage` (caché de la Asset Store, 2026-11-24). Todo vive en el espacio de nombres
`MoreMountains.Feedbacks`; el paquete se importa en `Assets/Feel/`.

## El patrón mínimo

- `MMF_Player` (componente, menú «More Mountains/Feedbacks/MMF Player») guarda una lista `FeedbacksList` de `MMF_Feedback`.
- Se dispara con `PlayFeedbacks()` (o `PlayFeedbacks(posicion, intensidad)`); `StopFeedbacks()` y `ResetFeedbacks()` lo paran.
- `InitializationMode` (`Script`, `Awake`, `Start`, `OnEnable`; por defecto `Start`) decide cuándo se prepara.
- Desde código, `AddFeedback(typeof(MMF_Scale))` añade uno y lo devuelve como `MMF_Feedback`.

```csharp
using MoreMountains.Feedbacks;

var player = go.AddComponent<MMF_Player>();
var escala = (MMF_Scale)player.AddFeedback(typeof(MMF_Scale));
escala.AnimateScaleTarget = go.transform;   // sin objetivo no hace nada
// en el juego, al golpear:
player.PlayFeedbacks();
```

## Los que más se usan

- `MMF_Scale`: `AnimateScaleTarget` (Transform), `Mode` (`Absolute`, `Additive`, `ToDestination`), `AnimateScaleDuration`
  (0,2 s), `DestinationScale`.
- `MMF_SquashAndStretch`: `SquashAndStretchTarget` (Transform).
- `MMF_CameraShake`: `CameraShakeProperties` (`MMCameraShakeProperties`: `Duration`, `Amplitude`, `Frequency`). Solo
  tiembla una cámara con `MMCameraShaker` (que añade solo su `MMWiggle`), en el mismo canal (`Channel`, 0 por defecto).
- `MMF_FreezeFrame`: `FreezeFrameDuration` (0,1 s). Necesita un `MMTimeManager` en la escena.

## Cómo comprobarlo

Tras el paso, `nomos unity probar --objeto <el objeto con el MMF_Player>`: sin errores de consola y el objeto está.
Si algo no tiembla o no escala, mira primero el objetivo (`AnimateScaleTarget`, el `MMCameraShaker` de la cámara).
