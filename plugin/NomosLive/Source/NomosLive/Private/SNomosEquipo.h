#pragma once

#include "CoreMinimal.h"
#include "Containers/Ticker.h"
#include "Widgets/SCompoundWidget.h"
#include "NomosDatos.h"

class FNomosServicio;
class SDockTab;
class SVerticalBox;

/** La ventana «Nomos Equipo»: una fila por persona con lo que hace y si está. Refresca cada 15 s solo si se ve. */
class SNomosEquipo : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SNomosEquipo) {}
	SLATE_END_ARGS()

	void Construct(const FArguments& InArgs, TSharedRef<FNomosServicio> InServicio);
	virtual ~SNomosEquipo() override;

	void PonerPestana(const TSharedRef<SDockTab>& Pestana) { MiPestana = Pestana; }
	/** Pide `/team` y `/leases`. */
	void Refrescar();
	void Mostrar(const TSharedPtr<FJsonValue>& Equipo, const TSharedPtr<FJsonValue>& MisReservas);

	const FNomosEquipo& Datos() const { return Leido; }
	bool HayError() const { return bError; }
	bool Apagado() const { return !bError && bLeido && !Leido.bEncendido; }

private:
	bool AlTick(float);
	bool SeVe() const;
	TSharedRef<SWidget> Fila(const FNomosPersona& Persona);
	FText Cabecera() const;

	TSharedPtr<FNomosServicio> Servicio;
	TWeakPtr<SDockTab> MiPestana;
	TSharedPtr<SVerticalBox> Lista;
	FTSTicker::FDelegateHandle Temporizador;
	FNomosEquipo Leido;
	FDateTime Actualizado;
	bool bLeido = false;
	bool bError = false;
};
