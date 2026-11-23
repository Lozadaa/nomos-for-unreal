#pragma once

#include "CoreMinimal.h"
#include "Containers/Ticker.h"
#include "Widgets/SCompoundWidget.h"

class FNomosServicio;
class FMenuBuilder;
class SDockTab;
class SWidgetSwitcher;
class SNomosConversacion;
class SNomosTareas;
class SNomosTeEsperan;

/** Menú de clic derecho junto al ratón. */
void NomosMenu(const TSharedRef<SWidget>& Padre, const FPointerEvent& Evento, TFunction<void(FMenuBuilder&)> Llenar);
/** Una ventanita con una caja por pista y «Enviar»; llama a AlAceptar con los textos (recortados). */
void NomosPedirTextos(const FText& Titulo, const TArray<FText>& Pistas, TFunction<void(const TArray<FString>&)> AlAceptar);

/** La ventana «Nomos»: fila de estado, fichas de los agentes y tres secciones. Refresca cada 3 s solo si se ve. */
class SNomosVentana : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SNomosVentana) {}
	SLATE_END_ARGS()

	void Construct(const FArguments& InArgs, TSharedRef<FNomosServicio> InServicio);
	virtual ~SNomosVentana() override;

	void PonerPestana(const TSharedRef<SDockTab>& Pestana) { MiPestana = Pestana; }
	/** Abre la sección Tareas en el detalle de esa tarea. */
	void AbrirTarea(const FString& TareaId);
	void Refrescar();

private:
	bool AlTick(float);
	bool SeVe() const;
	void PonerSeccion(int32 Seccion);
	void PausarOSeguir();
	FText Frase() const;
	FSlateColor ColorDeEstado() const;
	/** Una ficha por agente en marcha: punto de su color, nombre y rol (o «en <nivel>»). */
	void RehacerFichas();

	TSharedPtr<FNomosServicio> Servicio;
	TWeakPtr<SDockTab> MiPestana;
	TSharedPtr<SWidgetSwitcher> Secciones;
	TSharedPtr<SNomosConversacion> Conversacion;
	TSharedPtr<SNomosTareas> Tareas;
	TSharedPtr<SNomosTeEsperan> TeEsperan;
	TSharedPtr<class SWrapBox> Fichas;
	FDelegateHandle AlCambiarAgentes;
	FTSTicker::FDelegateHandle Temporizador;
	FDelegateHandle AlCambiarEstado;
	int32 SeccionActual = 0;
	bool bPausado = false;
};
