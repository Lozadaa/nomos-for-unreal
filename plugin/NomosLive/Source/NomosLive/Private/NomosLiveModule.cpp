#include "NomosLiveModule.h"

#include "Framework/Application/SlateApplication.h"
#include "Framework/Docking/TabManager.h"
#include "Misc/ConfigCacheIni.h"
#include "Misc/CoreDelegates.h"
#include "Misc/Paths.h"
#include "Modules/ModuleManager.h"
#include "NomosServicio.h"
#include "SNomosEquipo.h"
#include "SNomosVentana.h"
#include "Styling/AppStyle.h"
#include "ToolMenus.h"
#include "Widgets/Docking/SDockTab.h"
#include "Widgets/SWindow.h"

#define LOCTEXT_NAMESPACE "NomosLive"

IMPLEMENT_MODULE(FNomosLiveModule, NomosLive)

namespace
{
	const FName PestanaNomos(TEXT("NomosLive.Nomos"));
	const FName PestanaEquipo(TEXT("NomosLive.Equipo"));
	const TCHAR* Config = TEXT("NomosLive");
}

FNomosLiveModule& FNomosLiveModule::Get()
{
	return FModuleManager::LoadModuleChecked<FNomosLiveModule>(TEXT("NomosLive"));
}

bool FNomosLiveModule::EstaCargado()
{
	return FModuleManager::Get().IsModuleLoaded(TEXT("NomosLive"));
}

void FNomosLiveModule::StartupModule()
{
	ServicioNomos = MakeShared<FNomosServicio>(FPaths::ProjectDir());
	ServicioNomos->Comprobar();

	// un editor desatendido no registra ventanas ni dibuja: solo publica toques
	if (!FNomosServicio::EsEditorDePersona() || !FSlateApplication::IsInitialized())
	{
		return;
	}
	bConVentanas = true;
	FGlobalTabManager::Get()->RegisterNomadTabSpawner(PestanaNomos, FOnSpawnTab::CreateRaw(this, &FNomosLiveModule::CrearVentana))
		.SetDisplayName(LOCTEXT("Nomos", "Nomos"))
		.SetIcon(FSlateIcon(FAppStyle::GetAppStyleSetName(), "Icons.Comment"))
		.SetMenuType(ETabSpawnerMenuType::Hidden);
	FGlobalTabManager::Get()->RegisterNomadTabSpawner(PestanaEquipo, FOnSpawnTab::CreateRaw(this, &FNomosLiveModule::CrearEquipo))
		.SetDisplayName(LOCTEXT("NomosEquipo", "Nomos Equipo"))
		.SetIcon(FSlateIcon(FAppStyle::GetAppStyleSetName(), "Icons.GroupActors"))
		.SetMenuType(ETabSpawnerMenuType::Hidden);
	UToolMenus::RegisterStartupCallback(FSimpleMulticastDelegate::FDelegate::CreateRaw(this, &FNomosLiveModule::RegistrarMenus));
	AlSalir = FCoreDelegates::OnEnginePreExit.AddRaw(this, &FNomosLiveModule::GuardarTodo);
}

void FNomosLiveModule::ShutdownModule()
{
	if (bConVentanas)
	{
		FCoreDelegates::OnEnginePreExit.Remove(AlSalir);
		UToolMenus::UnRegisterStartupCallback(this);
		UToolMenus::UnregisterOwner(this);
		if (FSlateApplication::IsInitialized())
		{
			FGlobalTabManager::Get()->UnregisterNomadTabSpawner(PestanaNomos);
			FGlobalTabManager::Get()->UnregisterNomadTabSpawner(PestanaEquipo);
		}
	}
	ServicioNomos.Reset();
}

void FNomosLiveModule::RegistrarMenus()
{
	FToolMenuOwnerScoped Dueno(this);
	if (UToolMenu* Menu = UToolMenus::Get()->ExtendMenu("LevelEditor.MainMenu.Window"))
	{
		FToolMenuSection& Seccion = Menu->FindOrAddSection("Nomos", LOCTEXT("NomosSeccion", "Nomos"));
		Seccion.AddMenuEntry("NomosVentana", LOCTEXT("Nomos", "Nomos"), LOCTEXT("NomosTip", "Pídele trabajo a Nomos, mira sus tareas y decide lo que te espera"),
			FSlateIcon(FAppStyle::GetAppStyleSetName(), "Icons.Comment"),
			FUIAction(FExecuteAction::CreateLambda([this] { AbrirVentana(); })));
		Seccion.AddMenuEntry("NomosEquipo", LOCTEXT("NomosEquipo", "Nomos Equipo"), LOCTEXT("NomosEquipoTip", "Qué hace tu equipo y quién está"),
			FSlateIcon(FAppStyle::GetAppStyleSetName(), "Icons.GroupActors"),
			FUIAction(FExecuteAction::CreateLambda([this] { AbrirEquipo(); })));
	}
	if (UToolMenu* Barra = UToolMenus::Get()->ExtendMenu("LevelEditor.LevelEditorToolBar.User"))
	{
		FToolMenuSection& Seccion = Barra->FindOrAddSection("Nomos");
		Seccion.AddEntry(FToolMenuEntry::InitToolBarButton("NomosVentana",
			FUIAction(FExecuteAction::CreateLambda([this] { AbrirVentana(); })),
			LOCTEXT("Nomos", "Nomos"), LOCTEXT("NomosTip", "Pídele trabajo a Nomos, mira sus tareas y decide lo que te espera"),
			FSlateIcon(FAppStyle::GetAppStyleSetName(), "Icons.Comment")));
	}
}

TSharedRef<SDockTab> FNomosLiveModule::CrearVentana(const FSpawnTabArgs&)
{
	TSharedRef<SNomosVentana> Contenido = SNew(SNomosVentana, ServicioNomos.ToSharedRef());
	Ventana = Contenido;
	TSharedRef<SDockTab> Pestana = SNew(SDockTab)
		.TabRole(ETabRole::NomadTab)
		.Label(LOCTEXT("Nomos", "Nomos"))
		[
			Contenido
		];
	Pestana->SetOnTabClosed(SDockTab::FOnTabClosedCallback::CreateLambda([this](TSharedRef<SDockTab> Cerrada) { GuardarSitio(PestanaNomos, Cerrada); }));
	Contenido->PonerPestana(Pestana);
	Contenido->Refrescar();
	return Pestana;
}

TSharedRef<SDockTab> FNomosLiveModule::CrearEquipo(const FSpawnTabArgs&)
{
	TSharedRef<SNomosEquipo> Contenido = SNew(SNomosEquipo, ServicioNomos.ToSharedRef());
	TSharedRef<SDockTab> Pestana = SNew(SDockTab)
		.TabRole(ETabRole::NomadTab)
		.Label(LOCTEXT("NomosEquipo", "Nomos Equipo"))
		[
			Contenido
		];
	Pestana->SetOnTabClosed(SDockTab::FOnTabClosedCallback::CreateLambda([this](TSharedRef<SDockTab> Cerrada) { GuardarSitio(PestanaEquipo, Cerrada); }));
	Contenido->PonerPestana(Pestana);
	Contenido->Refrescar();
	return Pestana;
}

void FNomosLiveModule::AbrirEquipo()
{
	if (bConVentanas)
	{
		AbrirPestana(PestanaEquipo, FVector2D(360.f, 560.f));
	}
}

void FNomosLiveModule::AbrirVentana(const FString& TareaId)
{
	if (!bConVentanas)
	{
		return;
	}
	AbrirPestana(PestanaNomos, FVector2D(480.f, 720.f));
	if (TSharedPtr<SNomosVentana> V = Ventana.Pin(); V.IsValid() && !TareaId.IsEmpty())
	{
		V->AbrirTarea(TareaId);
	}
}

TSharedPtr<SDockTab> FNomosLiveModule::AbrirPestana(FName Id, FVector2D Tamano)
{
	const bool bYaAbierta = FGlobalTabManager::Get()->FindExistingLiveTab(FTabId(Id)).IsValid();
	TSharedPtr<SDockTab> Pestana = FGlobalTabManager::Get()->TryInvokeTab(FTabId(Id));
	if (!Pestana.IsValid() || bYaAbierta)
	{
		return Pestana;
	}
	// recién abierta: si quedó flotando, a su sitio de la última vez (o al tamaño por defecto)
	TSharedPtr<SWindow> Suya = Pestana->GetParentWindow();
	if (!Suya.IsValid() || Suya == FGlobalTabManager::Get()->GetRootWindow())
	{
		return Pestana;
	}
	const FString Clave = Id.ToString();
	const float Escala = Suya->GetDPIScaleFactor();
	FVector2D Medida(Tamano.X * Escala, Tamano.Y * Escala);
	double X = 0, Y = 0, W = 0, H = 0;
	if (GConfig->GetDouble(Config, *(Clave + TEXT(".W")), W, GEditorPerProjectIni) && GConfig->GetDouble(Config, *(Clave + TEXT(".H")), H, GEditorPerProjectIni)
		&& W > 100 && H > 100)
	{
		Medida = FVector2D(W, H);
	}
	Suya->Resize(Medida);
	if (GConfig->GetDouble(Config, *(Clave + TEXT(".X")), X, GEditorPerProjectIni) && GConfig->GetDouble(Config, *(Clave + TEXT(".Y")), Y, GEditorPerProjectIni))
	{
		FDisplayMetrics Pantallas;
		FSlateApplication::Get().GetCachedDisplayMetrics(Pantallas);
		const FPlatformRect& Todo = Pantallas.VirtualDisplayRect;
		// solo si la esquina sigue dentro de alguna pantalla (un monitor que ya no está la dejaría fuera)
		if (X >= Todo.Left && Y >= Todo.Top && X + 100 <= Todo.Right && Y + 40 <= Todo.Bottom)
		{
			Suya->MoveWindowTo(FVector2D(X, Y));
		}
	}
	return Pestana;
}

void FNomosLiveModule::GuardarSitio(FName Id, const TSharedRef<SDockTab>& Pestana)
{
	TSharedPtr<SWindow> Suya = Pestana->GetParentWindow();
	if (!Suya.IsValid() || Suya == FGlobalTabManager::Get()->GetRootWindow())
	{
		return;
	}
	const FString Clave = Id.ToString();
	const FVector2D Sitio = Suya->GetPositionInScreen();
	const FVector2D Medida = Suya->GetClientSizeInScreen();
	GConfig->SetDouble(Config, *(Clave + TEXT(".X")), Sitio.X, GEditorPerProjectIni);
	GConfig->SetDouble(Config, *(Clave + TEXT(".Y")), Sitio.Y, GEditorPerProjectIni);
	GConfig->SetDouble(Config, *(Clave + TEXT(".W")), Medida.X, GEditorPerProjectIni);
	GConfig->SetDouble(Config, *(Clave + TEXT(".H")), Medida.Y, GEditorPerProjectIni);
	GConfig->Flush(false, GEditorPerProjectIni);
}

void FNomosLiveModule::GuardarTodo()
{
	if (!FSlateApplication::IsInitialized())
	{
		return;
	}
	for (const FName& Id : {PestanaNomos, PestanaEquipo})
	{
		if (TSharedPtr<SDockTab> Pestana = FGlobalTabManager::Get()->FindExistingLiveTab(FTabId(Id)))
		{
			GuardarSitio(Id, Pestana.ToSharedRef());
		}
	}
}

#undef LOCTEXT_NAMESPACE
