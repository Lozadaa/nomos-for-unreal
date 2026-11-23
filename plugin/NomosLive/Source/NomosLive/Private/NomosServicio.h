#pragma once

#include "CoreMinimal.h"
#include "Containers/Ticker.h"
#include "Dom/JsonObject.h"
#include "Dom/JsonValue.h"

DECLARE_LOG_CATEGORY_EXTERN(LogNomos, Log, All);

enum class ENomosEstado : uint8 { SinNomos, Parado, Arrancando, Listo };

/** La respuesta ya leída: bOk solo con conexión, código 2xx y JSON válido. Las listas llegan como un FJsonValue de array. */
using FNomosRespuesta = TFunction<void(bool bOk, TSharedPtr<FJsonValue> Datos)>;

/**
 * Encuentra, arranca y llama al servicio de Nomos del proyecto. Todo es asíncrono: nada bloquea el editor.
 * Con el servicio caído reintenta a los 2, 5 y 15 s y luego cada 15 s.
 */
class FNomosServicio : public TSharedFromThis<FNomosServicio>
{
public:
	explicit FNomosServicio(const FString& InProyecto);
	~FNomosServicio();

	ENomosEstado Estado() const { return EstadoActual; }
	bool Comprobando() const { return bComprobando; }
	/** La frase de la fila de estado: «Nomos está parado», «Arrancando…», «Listo»… */
	FText Frase() const;

	/** Relee `.nomos/service.json` y prueba `/health`. */
	void Comprobar();
	/** Lanza `<Proyecto>/nomos.cmd start --data .nomos` sin ventana y espera su service.json 60 s. */
	void Iniciar();

	void Get(const FString& Ruta, FNomosRespuesta AlTerminar, float Plazo = 10.f);
	void Post(const FString& Ruta, const TSharedRef<FJsonObject>& Cuerpo, FNomosRespuesta AlTerminar, float Plazo = 10.f);

	/** Falso con -unattended, -RenderOffscreen o -NullRHI: ese editor no abre ventana ni dibuja, solo publica toques. */
	static bool EsEditorDePersona();

	/** Salta cuando cambia el estado (en el hilo del juego). */
	FSimpleMulticastDelegate AlCambiarEstado;

	const FString& Proyecto() const { return Dir; }

private:
	void Pedir(const FString& Verbo, const FString& Ruta, const FString& Cuerpo, FNomosRespuesta AlTerminar, float Plazo, bool bAvisarCaida);
	bool LeerServiceJson();
	void Poner(ENomosEstado Nuevo, const FText& NuevoAviso = FText::GetEmpty());
	void Caido();
	void ProgramarReintento();
	bool TickArranque(float);

	FString Dir;
	int32 Puerto = 0;
	FString Token;
	ENomosEstado EstadoActual = ENomosEstado::Parado;
	FText Aviso;
	int32 Reintentos = 0;
	bool bComprobando = false;
	double ArranqueHasta = 0;
	FTSTicker::FDelegateHandle Reintento;
	FTSTicker::FDelegateHandle Arranque;
};
