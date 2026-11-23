#pragma once

#include "CoreMinimal.h"
#include "Widgets/SCompoundWidget.h"
#include "NomosDatos.h"

class FNomosServicio;
class SScrollBox;
class SMultiLineEditableTextBox;

/** Los mensajes con su estado y respuestas, y la caja «Pídele algo a Nomos» (Enter envía). */
class SNomosConversacion : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SNomosConversacion) {}
	SLATE_END_ARGS()

	void Construct(const FArguments& InArgs, TSharedRef<FNomosServicio> InServicio);

	void Refrescar();
	/** nullptr o un JSON sin la forma esperada: «No pude leer Nomos». */
	void Mostrar(const TSharedPtr<FJsonValue>& Datos);
	bool HayError() const { return bError; }

	/** Un enlace a una tarea creada por el director. */
	TFunction<void(const FString& TareaId)> AlAbrirTarea;

private:
	FReply AlPulsarTecla(const FGeometry& Geometria, const FKeyEvent& Tecla);
	void Enviar();

	TSharedPtr<FNomosServicio> Servicio;
	TSharedPtr<SScrollBox> Lista;
	TSharedPtr<SMultiLineEditableTextBox> Caja;
	FString Firma;
	FText Aviso;
	bool bError = false;
	bool bEnviando = false;
};
