#pragma once

#include "CoreMinimal.h"
#include "Widgets/SCompoundWidget.h"
#include "NomosDatos.h"

class FNomosServicio;
class SVerticalBox;

/** Las Decisiones abiertas (un botón por opción, la recomendada resaltada) y las aprobaciones pendientes. */
class SNomosTeEsperan : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SNomosTeEsperan) {}
	SLATE_END_ARGS()

	void Construct(const FArguments& InArgs, TSharedRef<FNomosServicio> InServicio);

	/** Pide `/decisions?state=open` y `/approvals`. */
	void Refrescar();
	void Mostrar(const TSharedPtr<FJsonValue>& Decisiones, const TSharedPtr<FJsonValue>& Aprobaciones);

	/** Lo que lleva el contador del segmento. */
	int32 Cuenta() const { return NumDecisiones + NumAprobaciones; }
	bool HayError() const { return bError; }
	/** Por Decisión pintada, si cada uno de sus botones es la opción recomendada (pruebas). */
	const TArray<TArray<bool>>& Botones() const { return Pintados; }

	/** Cambió la cuenta (el segmento se repinta solo; esto avisa a quien quiera). */
	FSimpleDelegate AlCambiar;

private:
	void Resolver(const FString& DecisionId, const FString& OpcionId);
	void Aprobar(const FString& Id);
	void PedirCambios(const FString& Id, const FString& Titulo);

	TSharedPtr<FNomosServicio> Servicio;
	TSharedPtr<SVerticalBox> Lista;
	TArray<TArray<bool>> Pintados;
	TSharedPtr<FJsonValue> UltimasDecisiones;
	int32 Pendientes = 0;
	int32 NumDecisiones = 0;
	int32 NumAprobaciones = 0;
	FString Firma;
	FText Aviso;
	bool bError = false;
};
