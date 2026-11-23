#pragma once

#include "CoreMinimal.h"
#include "Modules/ModuleInterface.h"

class FNomosServicio;

class FNomosLiveModule : public IModuleInterface
{
public:
	virtual void StartupModule() override;
	virtual void ShutdownModule() override;

	static FNomosLiveModule& Get();
	static bool EstaCargado();

	/** Uno por editor: también en los desatendidos, que solo publican toques. */
	TSharedRef<FNomosServicio> Servicio() const { return ServicioNomos.ToSharedRef(); }

private:
	TSharedPtr<FNomosServicio> ServicioNomos;
};
