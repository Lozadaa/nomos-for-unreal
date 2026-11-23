#include "SNomosVentana.h"

#include "Dom/JsonObject.h"
#include "Framework/Application/SlateApplication.h"
#include "Framework/Docking/TabManager.h"
#include "Framework/MultiBox/MultiBoxBuilder.h"
#include "Misc/ConfigCacheIni.h"
#include "NomosDatos.h"
#include "NomosServicio.h"
#include "NomosVivoSubsystem.h"
#include "SNomosConversacion.h"
#include "SNomosTareas.h"
#include "SNomosTeEsperan.h"
#include "Styling/AppStyle.h"
#include "Widgets/Docking/SDockTab.h"
#include "Widgets/Images/SImage.h"
#include "Widgets/Input/SButton.h"
#include "Widgets/Input/SEditableTextBox.h"
#include "Widgets/Input/SMultiLineEditableTextBox.h"
#include "Widgets/Input/SSegmentedControl.h"
#include "Widgets/Layout/SBorder.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/Layout/SWidgetSwitcher.h"
#include "Widgets/Layout/SWrapBox.h"
#include "Widgets/SWindow.h"
#include "Widgets/Text/STextBlock.h"

#define LOCTEXT_NAMESPACE "NomosLive"

namespace
{
	const TCHAR* Seccion = TEXT("NomosLive");
	constexpr float CadaCuanto = 3.f;
	// ponytail: sondeo de 3 s desde C++ (cero tokens); si se nota lento, una petición larga sobre /events como la de los toques
}

void NomosMenu(const TSharedRef<SWidget>& Padre, const FPointerEvent& Evento, TFunction<void(FMenuBuilder&)> Llenar)
{
	FMenuBuilder Menu(true, nullptr);
	Llenar(Menu);
	const FWidgetPath Camino = Evento.GetEventPath() != nullptr ? *Evento.GetEventPath() : FWidgetPath();
	FSlateApplication::Get().PushMenu(Padre, Camino, Menu.MakeWidget(), Evento.GetScreenSpacePosition(), FPopupTransitionEffect(FPopupTransitionEffect::ContextMenu));
}

void NomosPedirTextos(const FText& Titulo, const TArray<FText>& Pistas, TFunction<void(const TArray<FString>&)> AlAceptar)
{
	TSharedRef<SVerticalBox> Campos = SNew(SVerticalBox);
	TArray<TSharedPtr<SMultiLineEditableTextBox>> Cajas;
	for (const FText& Pista : Pistas)
	{
		TSharedPtr<SMultiLineEditableTextBox> Caja;
		Campos->AddSlot().AutoHeight().Padding(0.f, 0.f, 0.f, 6.f)
		[
			SNew(SBox).MinDesiredHeight(Pistas.Num() > 1 && Cajas.IsEmpty() ? 28.f : 80.f)
			[
				SAssignNew(Caja, SMultiLineEditableTextBox).HintText(Pista).AutoWrapText(true)
			]
		];
		Cajas.Add(Caja);
	}
	TSharedRef<SWindow> Ventana = SNew(SWindow)
		.Title(Titulo)
		.ClientSize(FVector2D(420.f, 120.f + 80.f * Pistas.Num()))
		.SupportsMinimize(false)
		.SupportsMaximize(false);
	TWeakPtr<SWindow> VentanaDebil = Ventana;
	Ventana->SetContent(
		SNew(SBorder)
		.BorderImage(FAppStyle::GetBrush("Brushes.Panel"))
		.Padding(12.f)
		[
			SNew(SVerticalBox)
			+ SVerticalBox::Slot().FillHeight(1.f)
			[
				Campos
			]
			+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Right)
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().AutoWidth().Padding(0.f, 0.f, 6.f, 0.f)
				[
					SNew(SButton)
					.Text(LOCTEXT("Cancelar", "Cancelar"))
					.OnClicked_Lambda([VentanaDebil]
					{
						if (TSharedPtr<SWindow> V = VentanaDebil.Pin())
						{
							V->RequestDestroyWindow();
						}
						return FReply::Handled();
					})
				]
				+ SHorizontalBox::Slot().AutoWidth()
				[
					SNew(SButton)
					.ButtonStyle(FAppStyle::Get(), "PrimaryButton")
					.Text(LOCTEXT("Enviar", "Enviar"))
					.OnClicked_Lambda([VentanaDebil, Cajas, AlAceptar]
					{
						TArray<FString> Textos;
						for (const TSharedPtr<SMultiLineEditableTextBox>& Caja : Cajas)
						{
							Textos.Add(Caja->GetText().ToString().TrimStartAndEnd());
						}
						AlAceptar(Textos);
						if (TSharedPtr<SWindow> V = VentanaDebil.Pin())
						{
							V->RequestDestroyWindow();
						}
						return FReply::Handled();
					})
				]
			]
		]);
	FSlateApplication::Get().AddWindow(Ventana);
	if (!Cajas.IsEmpty())
	{
		FSlateApplication::Get().SetKeyboardFocus(Cajas[0]);
	}
}

void SNomosVentana::Construct(const FArguments&, TSharedRef<FNomosServicio> InServicio)
{
	Servicio = InServicio;
	GConfig->GetInt(Seccion, TEXT("Seccion"), SeccionActual, GEditorPerProjectIni);
	SeccionActual = FMath::Clamp(SeccionActual, 0, 2);

	auto SiHayNomos = [this] { return Servicio->Estado() == ENomosEstado::SinNomos ? EVisibility::Collapsed : EVisibility::Visible; };

	ChildSlot
	[
		SNew(SBorder)
		.BorderImage(FAppStyle::GetBrush("Brushes.Background"))
		.Padding(8.f)
		[
			SNew(SVerticalBox)
			// Sin Nomos: solo esto
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(STextBlock)
				.Text(LOCTEXT("SinNomosLargo", "Este proyecto no tiene Nomos. Desde el repo de Nomos: `nomos embed <juego>`"))
				.AutoWrapText(true)
				.Visibility_Lambda([this] { return Servicio->Estado() == ENomosEstado::SinNomos ? EVisibility::Visible : EVisibility::Collapsed; })
			]
			// fila de estado
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(SHorizontalBox)
				.Visibility_Lambda(SiHayNomos)
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0.f, 0.f, 6.f, 0.f)
				[
					SNew(SImage)
					.Image(FAppStyle::GetBrush("Icons.FilledCircle"))
					.DesiredSizeOverride(FVector2D(10.f, 10.f))
					.ColorAndOpacity(this, &SNomosVentana::ColorDeEstado)
				]
				+ SHorizontalBox::Slot().FillWidth(1.f).VAlign(VAlign_Center)
				[
					SNew(STextBlock).Text(this, &SNomosVentana::Frase)
				]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(4.f, 0.f, 0.f, 0.f)
				[
					SNew(SButton)
					.ButtonStyle(FAppStyle::Get(), "PrimaryButton")
					.Text(LOCTEXT("Iniciar", "Iniciar"))
					.ToolTipText(LOCTEXT("IniciarTip", "Arranca el servicio de Nomos de este juego"))
					.Visibility_Lambda([this] { return Servicio->Estado() == ENomosEstado::Parado ? EVisibility::Visible : EVisibility::Collapsed; })
					.OnClicked_Lambda([this] { Servicio->Iniciar(); return FReply::Handled(); })
				]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(4.f, 0.f, 0.f, 0.f)
				[
					SNew(SButton)
					.Text_Lambda([this] { return bPausado ? LOCTEXT("Seguir", "Seguir") : LOCTEXT("Parar", "Parar"); })
					.ToolTipText_Lambda([this]
					{
						return bPausado ? LOCTEXT("SeguirTip", "El director vuelve a repartir trabajo")
							: LOCTEXT("PararTip", "El director deja de repartir trabajo nuevo; lo que corre termina");
					})
					.Visibility_Lambda([this] { return Servicio->Estado() == ENomosEstado::Listo ? EVisibility::Visible : EVisibility::Collapsed; })
					.OnClicked_Lambda([this] { PausarOSeguir(); return FReply::Handled(); })
				]
			]
			// fichas de los agentes en marcha
			+ SVerticalBox::Slot().AutoHeight().Padding(0.f, 6.f, 0.f, 0.f)
			[
				SAssignNew(Fichas, SWrapBox)
				.UseAllottedSize(true)
				.InnerSlotPadding(FVector2D(6.f, 4.f))
				.Visibility_Lambda(SiHayNomos)
			]
			// segmentos
			+ SVerticalBox::Slot().AutoHeight().Padding(0.f, 8.f)
			[
				SNew(SSegmentedControl<int32>)
				.Visibility_Lambda(SiHayNomos)
				.Value_Lambda([this] { return SeccionActual; })
				.OnValueChanged(this, &SNomosVentana::PonerSeccion)
				+ SSegmentedControl<int32>::Slot(0).Text(LOCTEXT("Conversacion", "Conversación"))
				+ SSegmentedControl<int32>::Slot(1).Text(LOCTEXT("Tareas", "Tareas"))
				+ SSegmentedControl<int32>::Slot(2).Text_Lambda([this]
				{
					const int32 N = TeEsperan.IsValid() ? TeEsperan->Cuenta() : 0;
					return N > 0 ? FText::Format(LOCTEXT("TeEsperanN", "Te esperan ({0})"), FText::AsNumber(N)) : LOCTEXT("TeEsperan", "Te esperan");
				})
			]
			+ SVerticalBox::Slot().FillHeight(1.f)
			[
				SAssignNew(Secciones, SWidgetSwitcher)
				.Visibility_Lambda(SiHayNomos)
				.WidgetIndex_Lambda([this] { return SeccionActual; })
				+ SWidgetSwitcher::Slot()[SAssignNew(Conversacion, SNomosConversacion, InServicio)]
				+ SWidgetSwitcher::Slot()[SAssignNew(Tareas, SNomosTareas, InServicio)]
				+ SWidgetSwitcher::Slot()[SAssignNew(TeEsperan, SNomosTeEsperan, InServicio)]
			]
		]
	];

	Conversacion->AlAbrirTarea = [this](const FString& Id) { AbrirTarea(Id); };
	Tareas->ColorDeTarea = [](const FString& TareaId)
	{
		const UNomosVivoSubsystem* Vivo = UNomosVivoSubsystem::Get();
		return Vivo ? Vivo->ColorDeTarea(TareaId) : TOptional<FLinearColor>();
	};
	if (UNomosVivoSubsystem* Vivo = UNomosVivoSubsystem::Get())
	{
		AlCambiarAgentes = Vivo->AlCambiarAgentes.AddSP(this, &SNomosVentana::RehacerFichas);
	}
	RehacerFichas();
	AlCambiarEstado = Servicio->AlCambiarEstado.AddSP(this, &SNomosVentana::Refrescar);
	Temporizador = FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateSP(this, &SNomosVentana::AlTick), CadaCuanto);
}

SNomosVentana::~SNomosVentana()
{
	FTSTicker::GetCoreTicker().RemoveTicker(Temporizador);
	if (Servicio.IsValid())
	{
		Servicio->AlCambiarEstado.Remove(AlCambiarEstado);
	}
	if (UNomosVivoSubsystem* Vivo = UNomosVivoSubsystem::Get())
	{
		Vivo->AlCambiarAgentes.Remove(AlCambiarAgentes);
	}
}

void SNomosVentana::RehacerFichas()
{
	Fichas->ClearChildren();
	const UNomosVivoSubsystem* Vivo = UNomosVivoSubsystem::Get();
	if (!Vivo)
	{
		return;
	}
	for (const TPair<FString, FNomosAgenteVivo>& Par : Vivo->Agentes())
	{
		const FString RunId = Par.Key;
		auto Agente = [RunId]() -> const FNomosAgenteVivo*
		{
			const UNomosVivoSubsystem* V = UNomosVivoSubsystem::Get();
			return V ? V->Agente(RunId) : nullptr;
		};
		Fichas->AddSlot()
		[
			SNew(SBorder)
			.BorderImage(FAppStyle::GetBrush("Brushes.Panel"))
			.Padding(FMargin(6.f, 3.f))
			.ToolTipText_Lambda([Agente]
			{
				const FNomosAgenteVivo* A = Agente();
				const UNomosVivoSubsystem* V = UNomosVivoSubsystem::Get();
				return A && V ? V->Tooltip(*A) : FText::GetEmpty();
			})
			.OnMouseButtonUp_Lambda([this, RunId](const FGeometry&, const FPointerEvent& Evento)
			{
				UNomosVivoSubsystem* V = UNomosVivoSubsystem::Get();
				if (!V)
				{
					return FReply::Unhandled();
				}
				if (Evento.GetEffectingButton() == EKeys::RightMouseButton)
				{
					V->AbrirMenu(RunId, SharedThis(this), Evento);
				}
				else
				{
					V->IrALoQueToca(RunId);
				}
				return FReply::Handled();
			})
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0.f, 0.f, 4.f, 0.f)
				[
					SNew(SImage)
					.Image(FAppStyle::GetBrush("Icons.FilledCircle"))
					.DesiredSizeOverride(FVector2D(8.f, 8.f))
					.ColorAndOpacity_Lambda([Agente] { const FNomosAgenteVivo* A = Agente(); return FSlateColor(A ? A->Datos.Color : FLinearColor::Gray); })
				]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
				[
					SNew(STextBlock)
					.Font(FAppStyle::GetFontStyle("SmallFont"))
					.Text_Lambda([Agente]
					{
						const FNomosAgenteVivo* A = Agente();
						const UNomosVivoSubsystem* V = UNomosVivoSubsystem::Get();
						return A && V ? V->Ficha(*A) : FText::GetEmpty();
					})
				]
			]
		];
	}
}

bool SNomosVentana::SeVe() const
{
	TSharedPtr<SDockTab> Pestana = MiPestana.Pin();
	if (!Pestana.IsValid() || !Pestana->IsForeground())
	{
		return false;
	}
	TSharedPtr<SWindow> Ventana = Pestana->GetParentWindow();
	return Ventana.IsValid() && Ventana->IsVisible() && !Ventana->IsWindowMinimized();
}

bool SNomosVentana::AlTick(float)
{
	if (SeVe())
	{
		Refrescar();
	}
	return true;
}

void SNomosVentana::Refrescar()
{
	if (Servicio->Estado() != ENomosEstado::Listo)
	{
		// parado: el servicio ya reintenta a los 2, 5 y 15 s; aquí no se pide nada
		return;
	}
	TWeakPtr<SNomosVentana> Yo = SharedThis(this);
	Servicio->Get(TEXT("/status"), [Yo](bool bOk, TSharedPtr<FJsonValue> Datos)
	{
		TSharedPtr<SNomosVentana> S = Yo.Pin();
		TSharedPtr<FJsonObject> O = NomosDatos::Objeto(Datos);
		if (S.IsValid() && bOk && O.IsValid())
		{
			O->TryGetBoolField(TEXT("paused"), S->bPausado);
		}
	});
	TeEsperan->Refrescar();
	if (SeccionActual == 0)
	{
		Conversacion->Refrescar();
	}
	else if (SeccionActual == 1)
	{
		Tareas->Refrescar();
	}
}

void SNomosVentana::PonerSeccion(int32 Nueva)
{
	SeccionActual = Nueva;
	GConfig->SetInt(Seccion, TEXT("Seccion"), Nueva, GEditorPerProjectIni);
	Refrescar();
}

void SNomosVentana::AbrirTarea(const FString& TareaId)
{
	SeccionActual = 1;
	Tareas->AbrirTarea(TareaId);
}

void SNomosVentana::PausarOSeguir()
{
	TWeakPtr<SNomosVentana> Yo = SharedThis(this);
	Servicio->Post(bPausado ? TEXT("/director/resume") : TEXT("/director/pause"), MakeShared<FJsonObject>(), [Yo](bool bOk, TSharedPtr<FJsonValue> Datos)
	{
		TSharedPtr<SNomosVentana> S = Yo.Pin();
		TSharedPtr<FJsonObject> O = NomosDatos::Objeto(Datos);
		if (S.IsValid() && bOk && O.IsValid())
		{
			O->TryGetBoolField(TEXT("paused"), S->bPausado);
		}
	});
}

FText SNomosVentana::Frase() const
{
	const UNomosVivoSubsystem* Vivo = UNomosVivoSubsystem::Get();
	if (Servicio->Estado() != ENomosEstado::Listo || !Vivo || Vivo->Agentes().IsEmpty())
	{
		return Servicio->Frase();
	}
	const int32 N = Vivo->Agentes().Num();
	return FText::Format(N == 1 ? LOCTEXT("ListoUno", "Listo · 1 agente") : LOCTEXT("ListoN", "Listo · {0} agentes"), FText::AsNumber(N));
}

FSlateColor SNomosVentana::ColorDeEstado() const
{
	switch (Servicio->Estado())
	{
	case ENomosEstado::Listo: return FSlateColor(bPausado ? FLinearColor(0.95f, 0.65f, 0.15f) : FLinearColor(0.25f, 0.8f, 0.35f));
	case ENomosEstado::Arrancando: return FSlateColor(FLinearColor(0.95f, 0.65f, 0.15f));
	default: return FSlateColor::UseSubduedForeground();
	}
}

#undef LOCTEXT_NAMESPACE
