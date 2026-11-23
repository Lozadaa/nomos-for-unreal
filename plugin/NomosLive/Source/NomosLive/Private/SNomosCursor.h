#pragma once

#include "CoreMinimal.h"
#include "Widgets/SCompoundWidget.h"

class SCanvas;
class UNomosVivoSubsystem;

/** El cursor de un agente: flecha de su color, «Nombre · rol» y el texto del paso. Tooltip, clic y clic derecho. */
class SNomosCursor : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SNomosCursor) {}
		SLATE_ATTRIBUTE(float, Angulo)
	SLATE_END_ARGS()

	void Construct(const FArguments& InArgs, const FString& InRunId);

	virtual FReply OnMouseButtonDown(const FGeometry& Geometria, const FPointerEvent& Evento) override;
	virtual FReply OnMouseButtonUp(const FGeometry& Geometria, const FPointerEvent& Evento) override;

private:
	FString RunId;
};

/** La capa sobre el viewport del nivel con un cursor por agente; deja pasar el ratón fuera de los cursores. */
class SNomosCursorCapa : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SNomosCursorCapa) {}
	SLATE_END_ARGS()

	void Construct(const FArguments& InArgs);
	virtual void Tick(const FGeometry& Geometria, const double Tiempo, const float Delta) override;

	/** Rehace los cursores si cambió quién tiene cursor. */
	void Sincronizar(const TArray<FString>& RunIds);

private:
	struct FLugar
	{
		FVector2D Posicion = FVector2D::ZeroVector;
		bool bFuera = false;
		float Angulo = 0.f;
	};
	FLugar Calcular(const FString& RunId) const;

	TSharedPtr<SCanvas> Lienzo;
	TArray<FString> Actuales;
	TMap<FString, FLugar> Lugares;
	FVector2D Tamano = FVector2D(1.f, 1.f);
};
