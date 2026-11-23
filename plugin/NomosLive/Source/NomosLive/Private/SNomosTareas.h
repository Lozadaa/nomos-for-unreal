#pragma once

#include "CoreMinimal.h"
#include "Widgets/SCompoundWidget.h"
#include "Widgets/Views/SListView.h"
#include "NomosDatos.h"

class FNomosServicio;
class SWidgetSwitcher;
class ITableRow;
class STableViewBase;

/** La lista de tareas (abiertas primero) y el detalle de una, con un botón de volver. */
class SNomosTareas : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SNomosTareas) {}
	SLATE_END_ARGS()

	void Construct(const FArguments& InArgs, TSharedRef<FNomosServicio> InServicio);

	void Refrescar();
	void Mostrar(const TSharedPtr<FJsonValue>& Datos);
	void AbrirTarea(const FString& Id);
	void Volver();

	bool HayError() const { return bError; }
	/** Los ids en el orden en que se pintan (pruebas). */
	TArray<FString> Orden() const;

	/** El color del agente que lleva una tarea, si hay uno en marcha. */
	TFunction<TOptional<FLinearColor>(const FString& TareaId)> ColorDeTarea;

private:
	TSharedRef<ITableRow> Fila(TSharedPtr<FNomosTarea> Tarea, const TSharedRef<STableViewBase>& Tabla);
	TSharedPtr<SWidget> MenuDeFila();
	void MostrarDetalle(const TSharedPtr<FJsonValue>& Datos);

	TSharedPtr<FNomosServicio> Servicio;
	TSharedPtr<SWidgetSwitcher> Paginas;
	TSharedPtr<SListView<TSharedPtr<FNomosTarea>>> Vista;
	TArray<TSharedPtr<FNomosTarea>> Tareas;
	FString Firma;
	FString Abierta;
	FNomosTarea Detalle;
	bool bDetalleListo = false;
	FText Aviso;
	bool bError = false;
};
