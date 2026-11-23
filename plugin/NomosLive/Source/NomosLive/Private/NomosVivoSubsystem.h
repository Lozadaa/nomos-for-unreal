#pragma once

#include "CoreMinimal.h"
#include "Containers/Ticker.h"
#include "EditorSubsystem.h"
#include "NomosDatos.h"
#include "NomosVivoSubsystem.generated.h"

class AActor;
class SLevelViewport;
class SNomosCursorCapa;

/** Un agente vivo con su último toque y dónde se pinta su cursor. */
struct FNomosAgenteVivo
{
	FNomosAgente Datos;
	bool bConDatos = false;

	FNomosToque Toque;
	bool bConToque = false;
	double CuandoToque = 0;
	TArray<TWeakObjectPtr<AActor>> Tocados;

	/** El centro que se enseña viaja al nuevo en 0,25 s. */
	FVector Centro = FVector::ZeroVector;
	FVector CentroDesde = FVector::ZeroVector;
	FVector CentroHasta = FVector::ZeroVector;
	double ViajeDesde = -1000;

	/** Proyección del centro: coordenadas de dispositivo (-1..1) y si queda detrás de la cámara. */
	FVector2D Ndc = FVector2D::ZeroVector;
	bool bDetras = false;
};

/**
 * Solo en el editor de la persona: recoge los agentes (`GET /vivo/agentes` cada 5 s) y sus toques (petición larga
 * `GET /vivo/toques?espera=25` encadenada), dibuja la caja de lo que toca cada uno y su cursor sobre el viewport.
 * Todo es C++: no hay ninguna IA esperando detrás.
 */
UCLASS()
class UNomosVivoSubsystem : public UEditorSubsystem
{
	GENERATED_BODY()

public:
	static constexpr double Apagado = 8.0;
	static constexpr double Viaje = 0.25;
	static constexpr double CadaLista = 5.0;

	virtual void Initialize(FSubsystemCollectionBase& Collection) override;
	virtual void Deinitialize() override;

	static UNomosVivoSubsystem* Get();

	void RecibirAgentes(const TArray<FNomosAgente>& Nuevos);
	void RecibirToque(const FNomosToque& Toque);

	const TMap<FString, FNomosAgenteVivo>& Agentes() const { return Vivos; }
	const FNomosAgenteVivo* Agente(const FString& RunId) const { return Vivos.Find(RunId); }
	TOptional<FLinearColor> ColorDeTarea(const FString& TareaId) const;

	/** Ruta del paquete del mundo del editor (`/Game/Mapas/L_Uno`). */
	static FString NivelAbierto();
	/** Su último toque es de este nivel y algo de lo que tocó está en él. */
	bool TieneCursor(const FNomosAgenteVivo& Agente) const;
	/** Las cajas que se dibujan ahora, con el color de su agente. */
	TArray<TPair<FBox, FLinearColor>> Cajas() const;

	FText Ficha(const FNomosAgenteVivo& Agente) const;
	FText Tooltip(const FNomosAgenteVivo& Agente) const;
	void IrALoQueToca(const FString& RunId);
	void AbrirMenu(const FString& RunId, const TSharedRef<SWidget>& Padre, const FPointerEvent& Evento);

	/** El reloj del subsistema; las pruebas lo adelantan. */
	double Reloj() const { return FPlatformTime::Seconds() + Adelanto; }
	double Adelanto = 0;

	/** Cambió la lista de agentes o el nivel de alguno (las fichas se rehacen). */
	FSimpleMulticastDelegate AlCambiarAgentes;

private:
	bool Tick(float Delta);
	void PedirAgentes();
	void PedirToques();
	void Proyectar();
	void Dibujar() const;
	void ColocarCapa();
	static FBox CajaDe(const AActor* Actor);

	TMap<FString, FNomosAgenteVivo> Vivos;
	int64 UltimoN = 0;
	bool bPrimera = true;
	bool bPidiendoToques = false;
	bool bPidiendoLista = false;
	double ProximoToque = 0;
	double ProximaLista = 0;
	FTSTicker::FDelegateHandle Temporizador;
	TSharedPtr<SNomosCursorCapa> Capa;
	TWeakPtr<SLevelViewport> ViewportConCapa;
};
