#include "NomosLiveModule.h"

#include "Misc/Paths.h"
#include "Modules/ModuleManager.h"
#include "NomosServicio.h"

IMPLEMENT_MODULE(FNomosLiveModule, NomosLive)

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
}

void FNomosLiveModule::ShutdownModule()
{
	ServicioNomos.Reset();
}
