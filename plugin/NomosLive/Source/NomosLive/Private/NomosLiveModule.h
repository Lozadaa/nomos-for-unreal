#pragma once

#include "CoreMinimal.h"
#include "Modules/ModuleInterface.h"

class FNomosServicio;
class FSpawnTabArgs;
class SDockTab;
class SNomosVentana;

class FNomosLiveModule : public IModuleInterface
{
public:
	virtual void StartupModule() override;
	virtual void ShutdownModule() override;

	static FNomosLiveModule& Get();
	static bool EstaCargado();

	/** Uno por editor: también en los desatendidos, que solo publican toques. */
	TSharedRef<FNomosServicio> Servicio() const { return ServicioNomos.ToSharedRef(); }

	/** Abre (o trae delante) la ventana de Nomos; con TareaId, en el detalle de esa tarea. */
	void AbrirVentana(const FString& TareaId = FString());
	/** Abre (o trae delante) la ventana de equipo. */
	void AbrirEquipo();

private:
	void RegistrarMenus();
	TSharedRef<SDockTab> CrearVentana(const FSpawnTabArgs& Args);
	TSharedRef<SDockTab> CrearEquipo(const FSpawnTabArgs& Args);
	/** Pestaña nómada que se abre flotando; su ventana recuerda tamaño y posición. */
	TSharedPtr<SDockTab> AbrirPestana(FName Id, FVector2D Tamano);
	void GuardarSitio(FName Id, const TSharedRef<SDockTab>& Pestana);
	void GuardarTodo();

	TSharedPtr<FNomosServicio> ServicioNomos;
	TWeakPtr<SNomosVentana> Ventana;
	FDelegateHandle AlSalir;
	bool bConVentanas = false;
};
