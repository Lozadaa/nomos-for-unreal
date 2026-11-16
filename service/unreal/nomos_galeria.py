"""Nomos · galería: graba en el EDITOR caliente (-RenderOffscreen) un vídeo corto en bucle de cada casilla
(malla esquelética × clip) con la cámara y el sombreado del juego. Deja los cuadros PNG; Nomos los une con ffmpeg.

Trabajo (NOMOS_GALERIA, JSON): {segundos, fps, tamano: [ancho, alto], camara: "juego"|"frente", camaraJuego: {pitch, yaw,
distancia, ortografica, fov}, luz: {pitch, yaw, intensidad, color, cielo, exposicion}, posproceso: [rutas], stencil,
casillas: [{id, malla, clip, yaw, cuadros: carpeta}]}.
Informe (NOMOS_REPORT): {engine, casillas: [{id, ok, error, cuadros, duracion, aviso}], errores, ok}.

Por casilla: nivel en blanco sin guardar con suelo neutro, luz principal, relleno y contraluz; la malla con el clip
congelado instante a instante; los límites de la malla medidos a lo largo de todo el clip dan el encuadre; un
SceneCapture2D con el posproceso del juego vuelca `segundos × fps` cuadros que cierran el bucle. Una casilla que falla
(malla o clip que no carga) no detiene las demás. Al acabar vuelve a cargar el nivel que había (nada se guarda).

Corre en varios ticks: deja `nomos_pendiente` para nomos_caliente.py. Fuera del editor caliente se engancha él solo
al tick de Slate. Lo puro (plan de cuadros, encuadre, nombres) no necesita Unreal y se prueba con `python -I`.
"""
import json
import math
import os
import time

try:
    import unreal
except ImportError:  # pruebas fuera del editor: solo las funciones puras
    unreal = None

MAX_SEGUNDOS = 8.0
MUESTRAS_LIMITES = 12
CALENTAR_S = 1.5


# ---------------------------------------------------------------- puro

def nombre_cuadro(k):
    """Nombre del cuadro k, el que espera ffmpeg (`frame_%04d.png`)."""
    return f"frame_{k:04d}.png"


def plan_cuadros(duracion, segundos, fps, max_s=MAX_SEGUNDOS):
    """Instante del clip (s) de cada cuadro. Se graba un número entero de vueltas del clip lo más cerca posible de
    `segundos` (sin pasar de `max_s`), así el cuadro siguiente al último es el primero y el bucle no salta.
    Un clip sin duración da una pose fija de `segundos`."""
    fps = max(1, int(fps))
    if duracion <= 0:
        return [0.0] * max(1, int(round(segundos * fps)))
    vueltas = max(1, int(round(segundos / duracion)))
    while vueltas > 1 and vueltas * duracion > max_s:
        vueltas -= 1
    total = min(vueltas * duracion, max_s)  # un clip más largo que max_s se corta (ese bucle sí salta)
    n = max(2, int(round(total * fps)))
    return [round((k * total / n) % duracion, 5) for k in range(n)]


def muestras(duracion, n=MUESTRAS_LIMITES):
    """Instantes donde se miden los límites de la malla: repartidos por todo el clip, el último incluido."""
    if duracion <= 0:
        return [0.0]
    return [round(duracion * i / (n - 1), 5) for i in range(n)]


def adelante(pitch, yaw):
    """Vector adelante de Unreal (X adelante, Y derecha, Z arriba) para un pitch y un yaw en grados."""
    p, y = math.radians(pitch), math.radians(yaw)
    return (math.cos(p) * math.cos(y), math.cos(p) * math.sin(y), math.sin(p))


def unir(cajas):
    """Caja que contiene a todas: [(min, max), ...] → (min, max)."""
    mn = tuple(min(c[0][i] for c in cajas) for i in range(3))
    mx = tuple(max(c[1][i] for c in cajas) for i in range(3))
    return mn, mx


def camara_de(trabajo):
    """Pitch, yaw, fov, ortográfica y distancia de la cámara. «juego»: la de `camaraJuego`; si falta, tres cuartos a 35°
    (yaw -135: delante y a un lado de una malla que mira a +Y). «frente»: casi a ras, de cara."""
    if trabajo.get("camara") == "frente":
        return {"pitch": -8.0, "yaw": -90.0, "fov": 30.0, "ortografica": False, "distancia": None}
    cj = trabajo.get("camaraJuego") or {}
    return {"pitch": float(cj.get("pitch", -35.0)), "yaw": float(cj.get("yaw", -135.0)), "fov": float(cj.get("fov", 30.0)),
            "ortografica": bool(cj.get("ortografica", False)), "distancia": cj.get("distancia")}


def encuadre(caja, camara, aspecto=1.0, margen=1.12):
    """Dónde poner la cámara para que la caja (la de todo el clip) entre entera con `margen`.
    Devuelve {ubicacion, rotacion: (pitch, yaw, roll), fov, ortho, distancia}. El FOV de Unreal es horizontal."""
    mn, mx = caja
    centro = tuple((a + b) / 2 for a, b in zip(mn, mx))
    radio = max(1.0, math.sqrt(sum(((b - a) / 2) ** 2 for a, b in zip(mn, mx)))) * margen
    f = adelante(camara["pitch"], camara["yaw"])
    if camara["ortografica"]:
        ortho = 2 * radio * max(1.0, aspecto)
        distancia = float(camara.get("distancia") or radio * 4 + 200)
        fov = camara["fov"]
    else:
        fov = camara["fov"]
        h = math.radians(fov) / 2
        v = math.atan(math.tan(h) / aspecto)
        distancia = radio / math.sin(min(h, v))
        ortho = None
    ubicacion = tuple(c - d * distancia for c, d in zip(centro, f))
    return {"ubicacion": ubicacion, "rotacion": (camara["pitch"], camara["yaw"], 0.0), "fov": fov, "ortho": ortho,
            "distancia": round(distancia, 2)}


# ---------------------------------------------------------------- editor

if unreal is not None and os.environ.get("NOMOS_GALERIA"):
    REPORT = os.environ["NOMOS_REPORT"]
    TRABAJO = json.load(open(os.environ["NOMOS_GALERIA"], encoding="utf-8"))
    EN_CALIENTE = bool(os.environ.get("NOMOS_CALIENTE"))
    EAL = unreal.EditorAssetLibrary
    ACT = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    NIV = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    ANCHO, ALTO = (TRABAJO.get("tamano") or [480, 480])
    SEGUNDOS, FPS = float(TRABAJO.get("segundos", 3)), int(TRABAJO.get("fps", 24))
    CAMARA = camara_de(TRABAJO)
    LUZ = TRABAJO.get("luz") or {}
    report = {"engine": str(unreal.SystemLibrary.get_engine_version()), "casillas": [], "errores": [], "ok": False}
    st = {"fase": "preparar", "i": -1, "t": time.time(), "inicio": time.time(), "vivos": [], "handle": None}

    def mundo():
        return unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()

    def rot(pitch, yaw, roll=0.0):
        return unreal.Rotator(roll=roll, pitch=pitch, yaw=yaw)

    def luz_direccional(pitch, yaw, intensidad, color, sombras):
        a = ACT.spawn_actor_from_class(unreal.DirectionalLight, unreal.Vector(0, 0, 500), rot(pitch, yaw))
        c = a.get_component_by_class(unreal.DirectionalLightComponent)
        c.set_intensity(float(intensidad))
        c.set_light_color(unreal.LinearColor(*color, 1.0))
        c.set_cast_shadows(bool(sombras))
        st["escena"].append(a)
        return a

    def preparar():
        """Nivel en blanco (no se guarda), suelo, luces y la cámara de captura."""
        st["previo"] = mundo().get_outermost().get_name()
        unreal.EditorLoadingAndSavingUtils.new_blank_map(False)
        st["escena"] = []
        suelo = ACT.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 0))
        suelo.static_mesh_component.set_static_mesh(EAL.load_asset("/Engine/BasicShapes/Plane"))
        suelo.set_actor_scale3d(unreal.Vector(60, 60, 1))
        st["escena"].append(suelo)
        color = tuple(LUZ.get("color") or (1.0, 0.95, 0.88))
        intensidad = float(LUZ.get("intensidad", 6.0))
        pitch, yaw = float(LUZ.get("pitch", -50.0)), float(LUZ.get("yaw", -60.0))
        luz_direccional(pitch, yaw, intensidad, color, True)                              # principal
        luz_direccional(-20.0, yaw + 160.0, intensidad * float(LUZ.get("cielo", 0.35)), (0.75, 0.82, 1.0), False)  # relleno frío
        luz_direccional(-10.0, yaw + 200.0, intensidad * 0.5, (0.8, 0.9, 1.0), False)    # contraluz
        rt = unreal.RenderingLibrary.create_render_target2d(mundo(), int(ANCHO), int(ALTO), unreal.TextureRenderTargetFormat.RTF_RGBA8)
        captura = ACT.spawn_actor_from_class(unreal.SceneCapture2D, unreal.Vector(0, -500, 200), rot(-20, 90))
        cc = captura.capture_component2d
        cc.texture_target = rt
        cc.capture_source = unreal.SceneCaptureSource.SCS_FINAL_COLOR_LDR
        cc.capture_every_frame = False
        cc.capture_on_movement = False
        if CAMARA["ortografica"]:
            cc.projection_type = unreal.CameraProjectionMode.ORTHOGRAPHIC
        cc.fov_angle = CAMARA["fov"]
        pp = cc.post_process_settings
        # exposición fija: con la automática un nivel vacío se quema o se apaga según lo que ocupe el personaje
        pp.override_auto_exposure_method = True
        pp.auto_exposure_method = unreal.AutoExposureMethod.AEM_MANUAL
        pp.override_auto_exposure_bias = True
        pp.auto_exposure_bias = float(LUZ.get("exposicion", 0.0))
        materiales = []
        for ruta in TRABAJO.get("posproceso") or []:
            m = EAL.load_asset(ruta)
            if m is None:
                report["errores"].append(f"El posproceso {ruta} no carga: se graba sin él")
            else:
                materiales.append(unreal.WeightedBlendable(weight=1.0, object=m))
        if materiales:
            pp.weighted_blendables = unreal.WeightedBlendables(array=materiales)
        cc.post_process_settings = pp
        cc.post_process_blend_weight = 1.0
        st.update(rt=rt, captura=captura, cc=cc)
        st["escena"].append(captura)

    def poner_malla(comp, malla):
        for metodo in ("set_skinned_asset_and_update", "set_skeletal_mesh_asset", "set_skeletal_mesh"):
            if hasattr(comp, metodo):
                getattr(comp, metodo)(malla)
                return
        comp.set_editor_property("skeletal_mesh", malla)

    def cargar(casilla):
        """Malla y clip de la casilla en escena; error en frase si no cargan."""
        malla = EAL.load_asset(casilla["malla"])
        if malla is None or not isinstance(malla, unreal.SkeletalMesh):
            raise ValueError(f"La malla {casilla['malla']} no carga o no es una malla esquelética")
        clip = EAL.load_asset(casilla["clip"])
        if clip is None or not isinstance(clip, unreal.AnimSequenceBase):
            raise ValueError(f"La animación {casilla['clip']} no carga o no es una animación")
        actor = ACT.spawn_actor_from_class(unreal.SkeletalMeshActor, unreal.Vector(0, 0, 0), rot(0, float(casilla.get("yaw") or 0)))
        st["vivos"].append(actor)
        comp = actor.skeletal_mesh_component
        poner_malla(comp, malla)
        aviso = None
        try:
            esq_malla, esq_clip = malla.get_editor_property("skeleton"), clip.get_editor_property("skeleton")
            if esq_malla and esq_clip and esq_malla.get_path_name() != esq_clip.get_path_name():
                aviso = f"El clip es del esqueleto {esq_clip.get_name()} y la malla del {esq_malla.get_name()}"
        except Exception:  # noqa: BLE001
            pass
        if TRABAJO.get("stencil") is not None:
            comp.set_render_custom_depth(True)
            comp.set_custom_depth_stencil_value(int(TRABAJO["stencil"]))
        comp.set_animation_mode(unreal.AnimationMode.ANIMATION_SINGLE_NODE)
        comp.set_animation(clip)
        if hasattr(comp, "set_update_animation_in_editor"):  # sin esto el mundo del editor no refresca la pose
            comp.set_update_animation_in_editor(True)
        comp.set_play_rate(0.0)
        duracion = float(clip.get_play_length())
        return actor, comp, duracion, aviso

    def posar(comp, t):
        comp.set_play_rate(0.0)
        comp.set_position(float(t), False)

    def caja(actor):
        origen, extension = actor.get_actor_bounds(False)
        return ((origen.x - extension.x, origen.y - extension.y, origen.z - extension.z),
                (origen.x + extension.x, origen.y + extension.y, origen.z + extension.z))

    def limpiar():
        for a in st["vivos"]:
            ACT.destroy_actor(a)
        st["vivos"] = []

    def terminar():
        limpiar()
        try:
            if st.get("previo"):
                NIV.load_level(st["previo"])  # descarta el nivel en blanco sin guardarlo
        except Exception as e:  # noqa: BLE001
            report["errores"].append(f"No se pudo volver al nivel {st.get('previo')}: {e}")
        report["ms_total"] = round((time.time() - st["inicio"]) * 1000)
        report["ok"] = bool(report["casillas"]) and all(c["ok"] for c in report["casillas"])
        with open(REPORT, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=2, ensure_ascii=False)
        if st["handle"] is not None:
            unreal.unregister_slate_post_tick_callback(st["handle"])
            st["handle"] = None
        return True

    def cerrar_casilla(ok, error=None):
        c = st["casilla"]
        report["casillas"].append({"id": c["id"], "ok": ok, "error": error, "cuadros": st.get("k", 0),
                                   "duracion": round(st.get("duracion", 0.0), 3), "aviso": st.get("aviso")})
        limpiar()
        return siguiente()

    def siguiente():
        st["i"] += 1
        if st["i"] >= len(TRABAJO["casillas"]):
            return terminar()
        casilla = TRABAJO["casillas"][st["i"]]
        st.update(casilla=casilla, k=0, duracion=0.0, aviso=None, cajas=[], j=0)
        try:
            actor, comp, duracion, aviso = cargar(casilla)
        except Exception as e:  # noqa: BLE001
            return cerrar_casilla(False, str(e))
        os.makedirs(casilla["cuadros"], exist_ok=True)
        st.update(actor=actor, comp=comp, duracion=duracion, aviso=aviso, medir=muestras(duracion),
                  plan=plan_cuadros(duracion, SEGUNDOS, FPS), fase="medir")
        posar(comp, st["medir"][0])
        return False

    def nomos_pendiente():
        """Un paso por tick. Cada pose se pone en un tick y se lee (límites o captura) en el siguiente."""
        try:
            if st["fase"] == "preparar":
                preparar()
                st["fase"] = "calentar"
                st["t"] = time.time()
                return False
            if st["fase"] == "calentar":
                st["cc"].capture_scene()  # compila los shaders del posproceso antes del primer cuadro
                if time.time() - st["t"] >= CALENTAR_S:
                    return siguiente()
                return False
            if st["fase"] == "medir":
                st["cajas"].append(caja(st["actor"]))
                st["j"] += 1
                if st["j"] < len(st["medir"]):
                    posar(st["comp"], st["medir"][st["j"]])
                    return False
                e = encuadre(unir(st["cajas"]), CAMARA, float(ANCHO) / float(ALTO))
                st["captura"].set_actor_location_and_rotation(unreal.Vector(*e["ubicacion"]), rot(*e["rotacion"]), False, False)
                if e["ortho"]:
                    st["cc"].ortho_width = e["ortho"]
                st["cc"].fov_angle = e["fov"]
                st["fase"] = "grabar"
                posar(st["comp"], st["plan"][0])
                return False
            if st["fase"] == "grabar":
                c = st["casilla"]
                st["cc"].capture_scene()
                unreal.RenderingLibrary.export_render_target(mundo(), st["rt"], c["cuadros"], nombre_cuadro(st["k"]))
                if not os.path.isfile(os.path.join(c["cuadros"], nombre_cuadro(st["k"]))):
                    return cerrar_casilla(False, f"El cuadro {st['k']} no se escribió")
                st["k"] += 1
                if st["k"] >= len(st["plan"]):
                    return cerrar_casilla(True)
                posar(st["comp"], st["plan"][st["k"]])
                return False
            return terminar()
        except Exception as e:  # noqa: BLE001
            if st.get("casilla") and st["fase"] in ("medir", "grabar"):
                return cerrar_casilla(False, str(e))
            report["errores"].append(str(e))
            return terminar()

    if not EN_CALIENTE:
        # fuera del editor caliente nadie llama a nomos_pendiente: el tick de Slate lo hace
        def _tick(_dt):
            if nomos_pendiente() and os.environ.get("NOMOS_GALERIA_SALIR") == "1":
                unreal.SystemLibrary.quit_editor()
        st["handle"] = unreal.register_slate_post_tick_callback(_tick)
