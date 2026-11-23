#include "NomosVivoSubsystem.h"

#include "DrawDebugHelpers.h"
#include "Dom/JsonObject.h"
#include "Editor.h"
#include "Engine/World.h"
#include "Framework/Application/SlateApplication.h"
#include "Framework/MultiBox/MultiBoxBuilder.h"
#include "GameFramework/Actor.h"
#include "LevelEditor.h"
#include "LevelEditorViewport.h"
#include "Misc/PackageName.h"
#include "Modules/ModuleManager.h"
#include "NomosLiveModule.h"
#include "NomosServicio.h"
#include "SceneView.h"
#include "SLevelViewport.h"
#include "SNomosCursor.h"
#include "SNomosVentana.h"
#include "Styling/AppStyle.h"

#define LOCTEXT_NAMESPACE "NomosLive"

UNomosVivoSubsystem* UNomosVivoSubsystem::Get()
{
	return GEditor ? GEditor->GetEditorSubsystem<UNomosVivoSubsystem>() : nullptr;
}

void UNomosVivoSubsystem::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	// el editor desatendido no recoge ni dibuja: solo publica sus toques (NomosPaso)
	if (!FNomosServicio::EsEditorDePersona() || !FSlateApplication::IsInitialized())
	{
		return;
	}
	Temporizador = FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateUObject(this, &UNomosVivoSubsystem::Tick), 0.f);
}

void UNomosVivoSubsystem::Deinitialize()
{
	FTSTicker::GetCoreTicker().RemoveTicker(Temporizador);
	if (TSharedPtr<SLevelViewport> Viewport = ViewportConCapa.Pin(); Viewport.IsValid() && Capa.IsValid())
	{
		Viewport->RemoveOverlayWidget(Capa.ToSharedRef());
	}
	Capa.Reset();
	Super::Deinitialize();
}

FString UNomosVivoSubsystem::NivelAbierto()
{
	const UWorld* Mundo = GEditor ? GEditor->GetEditorWorldContext().World() : nullptr;
	return Mundo ? Mundo->GetOutermost()->GetName() : FString();
}

FBox UNomosVivoSubsystem::CajaDe(const AActor* Actor)
{
	FVector Centro, Extension;
	Actor->GetActorBounds(false, Centro, Extension, true);
	if (Extension.IsNearlyZero())
	{
		// un actor sin nada que se vea (una cámara vacía, un punto): una caja pequeña en su sitio
		return FBox::BuildAABB(Actor->GetActorLocation(), FVector(25.0));
	}
	return FBox::BuildAABB(Centro, Extension);
}

void UNomosVivoSubsystem::RecibirAgentes(const TArray<FNomosAgente>& Nuevos)
{
	const double Ahora = Reloj();
	TSet<FString> Vistos;
	bool bCambio = false;
	for (const FNomosAgente& Nuevo : Nuevos)
	{
		FNomosAgenteVivo* Vivo = Vivos.Find(Nuevo.RunId);
		if (!Vivo)
		{
			Vivo = &Vivos.Add(Nuevo.RunId);
			bCambio = true;
		}
		bCambio |= Vivo->Datos.Nombre != Nuevo.Nombre || Vivo->Datos.Rol != Nuevo.Rol;
		Vivo->Datos = Nuevo;
		Vivo->bConDatos = true;
		Vistos.Add(Nuevo.RunId);
	}
	for (auto It = Vivos.CreateIterator(); It; ++It)
	{
		// el que ya no está en marcha se va, salvo que su último toque siga encendido
		if (!Vistos.Contains(It.Key()) && !(It.Value().bConToque && Ahora - It.Value().CuandoToque < Apagado))
		{
			It.RemoveCurrent();
			bCambio = true;
		}
	}
	if (bCambio)
	{
		AlCambiarAgentes.Broadcast();
	}
}

void UNomosVivoSubsystem::RecibirToque(const FNomosToque& Toque)
{
	FNomosAgenteVivo* Vivo = Vivos.Find(Toque.RunId);
	bool bCambio = false;
	if (!Vivo)
	{
		Vivo = &Vivos.Add(Toque.RunId);
		Vivo->Datos.RunId = Toque.RunId;
		Vivo->Datos.Nombre = LOCTEXT("AgenteSinNombre", "Agente").ToString();
		ProximaLista = 0; // un runId desconocido: se pide la lista ya
		bCambio = true;
	}
	bCambio |= Vivo->Toque.Nivel != Toque.Nivel;
	const bool bTeniaCentro = Vivo->bConToque && Vivo->ViajeDesde > -100;
	Vivo->Toque = Toque;
	Vivo->bConToque = true;
	Vivo->CuandoToque = Reloj();
	Vivo->Tocados.Reset();
	const UWorld* Mundo = GEditor ? GEditor->GetEditorWorldContext().World() : nullptr;
	if (Toque.Nivel == NivelAbierto())
	{
		for (const FNomosActorTocado& Tocado : Toque.Actores)
		{
			AActor* Actor = FindObject<AActor>(nullptr, *Tocado.Ruta);
			if (IsValid(Actor) && Actor->GetWorld() == Mundo)
			{
				Vivo->Tocados.Add(Actor);
			}
		}
	}
	if (!Vivo->Tocados.IsEmpty())
	{
		const FVector Destino = CajaDe(Vivo->Tocados.Last().Get()).GetCenter();
		if (bTeniaCentro)
		{
			Vivo->CentroDesde = Vivo->Centro;
			Vivo->CentroHasta = Destino;
			Vivo->ViajeDesde = Reloj();
		}
		else
		{
			Vivo->Centro = Vivo->CentroDesde = Vivo->CentroHasta = Destino;
			Vivo->ViajeDesde = Reloj() - Viaje;
		}
	}
	if (bCambio)
	{
		AlCambiarAgentes.Broadcast();
	}
}

TOptional<FLinearColor> UNomosVivoSubsystem::ColorDeTarea(const FString& TareaId) const
{
	for (const TPair<FString, FNomosAgenteVivo>& Par : Vivos)
	{
		if (Par.Value.bConDatos && Par.Value.Datos.TareaId == TareaId)
		{
			return Par.Value.Datos.Color;
		}
	}
	return {};
}

bool UNomosVivoSubsystem::TieneCursor(const FNomosAgenteVivo& Agente) const
{
	if (!Agente.bConToque || Agente.Toque.Nivel != NivelAbierto() || Agente.ViajeDesde < -100)
	{
		return false;
	}
	return Agente.Tocados.ContainsByPredicate([](const TWeakObjectPtr<AActor>& A) { return A.IsValid(); });
}

TArray<TPair<FBox, FLinearColor>> UNomosVivoSubsystem::Cajas() const
{
	TArray<TPair<FBox, FLinearColor>> Out;
	const double Ahora = Reloj();
	const FString Nivel = NivelAbierto();
	for (const TPair<FString, FNomosAgenteVivo>& Par : Vivos)
	{
		const FNomosAgenteVivo& A = Par.Value;
		if (!A.bConToque || Ahora - A.CuandoToque >= Apagado || A.Toque.Nivel != Nivel)
		{
			continue;
		}
		for (const TWeakObjectPtr<AActor>& Actor : A.Tocados)
		{
			if (Actor.IsValid())
			{
				Out.Emplace(CajaDe(Actor.Get()), A.Datos.Color);
			}
		}
	}
	return Out;
}

FText UNomosVivoSubsystem::Ficha(const FNomosAgenteVivo& Agente) const
{
	if (Agente.bConToque && !Agente.Toque.Nivel.IsEmpty() && Agente.Toque.Nivel != NivelAbierto())
	{
		return FText::Format(LOCTEXT("FichaOtroNivel", "{0} · en {1}"), FText::FromString(Agente.Datos.Nombre),
			FText::FromString(FPackageName::GetShortName(Agente.Toque.Nivel)));
	}
	return FText::Format(LOCTEXT("Ficha", "{0} · {1}"), FText::FromString(Agente.Datos.Nombre), FText::FromString(Agente.Datos.Rol));
}

FText UNomosVivoSubsystem::Tooltip(const FNomosAgenteVivo& Agente) const
{
	TArray<FString> Lineas;
	Lineas.Add(Agente.Datos.Titulo.IsEmpty() ? Agente.Datos.Nombre : Agente.Datos.Titulo);
	if (!Agente.Datos.Ahora.IsEmpty())
	{
		Lineas.Add(Agente.Datos.Ahora);
	}
	if (Agente.Datos.Desde.GetTicks() > 0)
	{
		Lineas.Add(FText::Format(LOCTEXT("Lleva", "lleva {0}"), NomosDatos::Duracion(FDateTime::UtcNow() - Agente.Datos.Desde)).ToString());
	}
	if (Agente.bConToque && (!Agente.Toque.Actores.IsEmpty() || Agente.Toque.Mas > 0))
	{
		TArray<FString> Etiquetas;
		for (const FNomosActorTocado& A : Agente.Toque.Actores)
		{
			Etiquetas.Add(A.Etiqueta.IsEmpty() ? FPackageName::GetShortName(A.Ruta) : A.Etiqueta);
		}
		Lineas.Add(LOCTEXT("Toca", "Toca: ").ToString() + NomosDatos::Lista(Etiquetas, 5, Agente.Toque.Mas));
		if (Agente.Toque.Nivel != NivelAbierto())
		{
			Lineas.Add(FText::Format(LOCTEXT("EnNivel", "en {0}"), FText::FromString(FPackageName::GetShortName(Agente.Toque.Nivel))).ToString());
		}
	}
	if (!Agente.Datos.Archivos.IsEmpty())
	{
		Lineas.Add(LOCTEXT("Reserva", "Reserva: ").ToString() + NomosDatos::Lista(Agente.Datos.Archivos, 5));
	}
	return FText::FromString(FString::Join(Lineas, TEXT("\n")));
}

void UNomosVivoSubsystem::IrALoQueToca(const FString& RunId)
{
	const FNomosAgenteVivo* A = Vivos.Find(RunId);
	if (!A || !GEditor)
	{
		return;
	}
	FBox Caja(ForceInit);
	for (const TWeakObjectPtr<AActor>& Actor : A->Tocados)
	{
		if (Actor.IsValid())
		{
			Caja += CajaDe(Actor.Get());
		}
	}
	if (Caja.IsValid)
	{
		GEditor->MoveViewportCamerasToBox(Caja, true);
	}
}

void UNomosVivoSubsystem::AbrirMenu(const FString& RunId, const TSharedRef<SWidget>& Padre, const FPointerEvent& Evento)
{
	const FNomosAgenteVivo* A = Vivos.Find(RunId);
	const FString TareaId = A ? A->Datos.TareaId : FString();
	TWeakObjectPtr<UNomosVivoSubsystem> Yo(this);
	NomosMenu(Padre, Evento, [Yo, RunId, TareaId](FMenuBuilder& Menu)
	{
		Menu.AddMenuEntry(LOCTEXT("IrA", "Ir a lo que toca"), LOCTEXT("IrATip", "La cámara del viewport enfoca lo último que tocó"),
			FSlateIcon(FAppStyle::GetAppStyleSetName(), "Icons.Search"),
			FUIAction(FExecuteAction::CreateLambda([Yo, RunId] { if (Yo.IsValid()) { Yo->IrALoQueToca(RunId); } })));
		if (!TareaId.IsEmpty() && TareaId != TEXT("director"))
		{
			Menu.AddMenuEntry(LOCTEXT("AbrirTarea", "Abrir su tarea"), LOCTEXT("AbrirTareaTip", "La ventana de Nomos, en el detalle de su tarea"),
				FSlateIcon(FAppStyle::GetAppStyleSetName(), "Icons.Info"),
				FUIAction(FExecuteAction::CreateLambda([TareaId] { FNomosLiveModule::Get().AbrirVentana(TareaId); })));
		}
		Menu.AddMenuEntry(LOCTEXT("PararNomos", "Parar Nomos"), LOCTEXT("PararNomosTip", "El director deja de repartir trabajo nuevo"),
			FSlateIcon(FAppStyle::GetAppStyleSetName(), "Icons.XCircle"),
			FUIAction(FExecuteAction::CreateLambda([] { FNomosLiveModule::Get().Servicio()->Post(TEXT("/director/pause"), MakeShared<FJsonObject>(), nullptr); })));
	});
}

bool UNomosVivoSubsystem::Tick(float)
{
	TSharedRef<FNomosServicio> Servicio = FNomosLiveModule::Get().Servicio();
	const double Ahora = Reloj();
	if (Servicio->Estado() == ENomosEstado::Listo)
	{
		if (!bPidiendoToques && Ahora >= ProximoToque)
		{
			PedirToques();
		}
		if (!bPidiendoLista && Ahora >= ProximaLista)
		{
			PedirAgentes();
		}
	}
	for (TPair<FString, FNomosAgenteVivo>& Par : Vivos)
	{
		FNomosAgenteVivo& A = Par.Value;
		const double Alfa = FMath::Clamp((Ahora - A.ViajeDesde) / Viaje, 0.0, 1.0);
		A.Centro = FMath::Lerp(A.CentroDesde, A.CentroHasta, Alfa);
	}
	const bool bJugando = GEditor && GEditor->PlayWorld != nullptr;
	if (!bJugando)
	{
		Dibujar();
		Proyectar();
	}
	ColocarCapa();
	return true;
}

void UNomosVivoSubsystem::PedirToques()
{
	bPidiendoToques = true;
	const FString Ruta = bPrimera ? FString(TEXT("/vivo/toques?desde=0&espera=0"))
		: FString::Printf(TEXT("/vivo/toques?desde=%lld&espera=25"), UltimoN);
	TWeakObjectPtr<UNomosVivoSubsystem> Yo(this);
	FNomosLiveModule::Get().Servicio()->Get(Ruta, [Yo](bool bOk, TSharedPtr<FJsonValue> Datos)
	{
		UNomosVivoSubsystem* S = Yo.Get();
		if (!S)
		{
			return;
		}
		S->bPidiendoToques = false;
		int64 N = 0;
		TArray<FNomosToque> Toques;
		if (!bOk || !NomosDatos::LeerToques(Datos, N, Toques))
		{
			// un servicio sin /vivo o que falla: no se insiste hasta dentro de 15 s
			S->ProximoToque = S->Reloj() + 15.0;
			return;
		}
		if (!S->bPrimera)
		{
			for (const FNomosToque& Toque : Toques)
			{
				if (Toque.N > S->UltimoN || N < S->UltimoN)
				{
					S->RecibirToque(Toque);
				}
			}
		}
		// la primera vuelta solo dice por dónde va; un n menor es un servicio reiniciado
		S->bPrimera = false;
		S->UltimoN = N;
	}, 30.f);
}

void UNomosVivoSubsystem::PedirAgentes()
{
	bPidiendoLista = true;
	TWeakObjectPtr<UNomosVivoSubsystem> Yo(this);
	FNomosLiveModule::Get().Servicio()->Get(TEXT("/vivo/agentes"), [Yo](bool bOk, TSharedPtr<FJsonValue> Datos)
	{
		UNomosVivoSubsystem* S = Yo.Get();
		if (!S)
		{
			return;
		}
		S->bPidiendoLista = false;
		TArray<FNomosAgente> Nuevos;
		if (bOk && NomosDatos::LeerAgentes(Datos, Nuevos))
		{
			S->RecibirAgentes(Nuevos);
			S->ProximaLista = S->Reloj() + CadaLista;
		}
		else
		{
			S->ProximaLista = S->Reloj() + 15.0;
		}
	});
}

void UNomosVivoSubsystem::Dibujar() const
{
	UWorld* Mundo = GEditor ? GEditor->GetEditorWorldContext().World() : nullptr;
	if (!Mundo)
	{
		return;
	}
	const TArray<TPair<FBox, FLinearColor>> Lista = Cajas();
	// ponytail: caja de alambre, no silueta; si se queda corta, pasar a Custom Depth con un material de post-proceso
	for (const TPair<FBox, FLinearColor>& Caja : Lista)
	{
		DrawDebugBox(Mundo, Caja.Key.GetCenter(), Caja.Key.GetExtent(), Caja.Value.ToFColor(true), false, -1.f, SDPG_Foreground, 2.f);
	}
	if (!Lista.IsEmpty())
	{
		// con el viewport sin tiempo real, las cajas solo salen si se repinta
		GEditor->RedrawLevelEditingViewports(false);
	}
}

void UNomosVivoSubsystem::Proyectar()
{
	TSharedPtr<SLevelViewport> Viewport = ViewportConCapa.Pin();
	if (!Viewport.IsValid())
	{
		return;
	}
	FLevelEditorViewportClient& Cliente = Viewport->GetLevelViewportClient();
	if (!Cliente.Viewport || Cliente.Viewport->GetSizeXY().X <= 0 || Cliente.Viewport->GetSizeXY().Y <= 0)
	{
		return;
	}
	bool bAlguno = false;
	for (const TPair<FString, FNomosAgenteVivo>& Par : Vivos)
	{
		bAlguno |= TieneCursor(Par.Value);
	}
	if (!bAlguno)
	{
		return;
	}
	FSceneViewFamilyContext Familia(FSceneViewFamily::ConstructionValues(Cliente.Viewport, Cliente.GetScene(), Cliente.EngineShowFlags));
	const FSceneView* Vista = Cliente.CalcSceneView(&Familia);
	if (!Vista)
	{
		return;
	}
	const FMatrix VistaProyeccion = Vista->ViewMatrices.GetViewProjectionMatrix();
	for (TPair<FString, FNomosAgenteVivo>& Par : Vivos)
	{
		FNomosAgenteVivo& A = Par.Value;
		const FVector4 Clip = VistaProyeccion.TransformFVector4(FVector4(A.Centro, 1.0));
		A.bDetras = Clip.W <= KINDA_SMALL_NUMBER;
		const double W = FMath::Max(FMath::Abs(Clip.W), KINDA_SMALL_NUMBER);
		A.Ndc = FVector2D(Clip.X / W, Clip.Y / W);
	}
}

void UNomosVivoSubsystem::ColocarCapa()
{
	if (!FModuleManager::Get().IsModuleLoaded(TEXT("LevelEditor")))
	{
		return;
	}
	FLevelEditorModule& LevelEditor = FModuleManager::GetModuleChecked<FLevelEditorModule>(TEXT("LevelEditor"));
	TSharedPtr<SLevelViewport> Activo = LevelEditor.GetFirstActiveLevelViewport();
	if (!Capa.IsValid())
	{
		Capa = SNew(SNomosCursorCapa);
	}
	if (Activo != ViewportConCapa.Pin())
	{
		if (TSharedPtr<SLevelViewport> Viejo = ViewportConCapa.Pin())
		{
			Viejo->RemoveOverlayWidget(Capa.ToSharedRef());
		}
		if (Activo.IsValid())
		{
			Activo->AddOverlayWidget(Capa.ToSharedRef());
		}
		ViewportConCapa = Activo;
	}
	// durante PIE no se dibuja nada; al salir vuelve
	const bool bJugando = GEditor && GEditor->PlayWorld != nullptr;
	Capa->SetVisibility(bJugando ? EVisibility::Collapsed : EVisibility::SelfHitTestInvisible);
	TArray<FString> ConCursor;
	if (!bJugando)
	{
		for (const TPair<FString, FNomosAgenteVivo>& Par : Vivos)
		{
			if (TieneCursor(Par.Value))
			{
				ConCursor.Add(Par.Key);
			}
		}
	}
	Capa->Sincronizar(ConCursor);
}

#undef LOCTEXT_NAMESPACE
