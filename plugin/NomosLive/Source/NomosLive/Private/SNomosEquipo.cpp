#include "SNomosEquipo.h"

#include "Dom/JsonObject.h"
#include "Framework/MultiBox/MultiBoxBuilder.h"
#include "Misc/Paths.h"
#include "NomosServicio.h"
#include "SNomosVentana.h"
#include "Styling/AppStyle.h"
#include "Widgets/Docking/SDockTab.h"
#include "Widgets/Images/SImage.h"
#include "Widgets/Layout/SBorder.h"
#include "Widgets/Layout/SScrollBox.h"
#include "Widgets/SWindow.h"
#include "Widgets/Text/STextBlock.h"

#define LOCTEXT_NAMESPACE "NomosLive"

namespace
{
	constexpr float CadaCuanto = 15.f;

	FLinearColor ColorDe(const FString& Estado)
	{
		if (Estado == TEXT("trabajando")) return FLinearColor(0.25f, 0.8f, 0.35f);
		if (Estado == TEXT("conectado")) return FLinearColor(0.95f, 0.65f, 0.15f);
		return FLinearColor(0.45f, 0.45f, 0.45f);
	}
}

void SNomosEquipo::Construct(const FArguments&, TSharedRef<FNomosServicio> InServicio)
{
	Servicio = InServicio;
	ChildSlot
	[
		SNew(SBorder)
		.BorderImage(FAppStyle::GetBrush("Brushes.Background"))
		.Padding(8.f)
		[
			SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight().Padding(0.f, 0.f, 0.f, 8.f)
			[
				SNew(STextBlock).Text(this, &SNomosEquipo::Cabecera).AutoWrapText(true)
			]
			+ SVerticalBox::Slot().FillHeight(1.f)
			[
				SNew(SScrollBox)
				+ SScrollBox::Slot()
				[
					SAssignNew(Lista, SVerticalBox)
				]
			]
		]
	];
	Temporizador = FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateSP(this, &SNomosEquipo::AlTick), CadaCuanto);
}

SNomosEquipo::~SNomosEquipo()
{
	FTSTicker::GetCoreTicker().RemoveTicker(Temporizador);
}

bool SNomosEquipo::SeVe() const
{
	TSharedPtr<SDockTab> Pestana = MiPestana.Pin();
	if (!Pestana.IsValid() || !Pestana->IsForeground())
	{
		return false;
	}
	TSharedPtr<SWindow> Ventana = Pestana->GetParentWindow();
	return Ventana.IsValid() && Ventana->IsVisible() && !Ventana->IsWindowMinimized();
}

bool SNomosEquipo::AlTick(float)
{
	if (SeVe())
	{
		Refrescar();
	}
	return true;
}

FText SNomosEquipo::Cabecera() const
{
	switch (Servicio->Estado())
	{
	case ENomosEstado::SinNomos: return LOCTEXT("EquipoSinNomos", "Este proyecto no tiene Nomos.");
	case ENomosEstado::Listo: break;
	default: return Servicio->Frase();
	}
	if (bError)
	{
		return LOCTEXT("NoPude", "No pude leer Nomos");
	}
	if (!bLeido)
	{
		return LOCTEXT("Cargando", "Cargando…");
	}
	if (!Leido.bEncendido)
	{
		return LOCTEXT("EquipoApagado", "El equipo está apagado en este proyecto. Se enciende con `nomos team init`");
	}
	return FText::Format(LOCTEXT("CabeceraEquipo", "{0} en el equipo · {1} conectados · actualizado {2}"),
		FText::AsNumber(Leido.Personas.Num()), FText::AsNumber(Leido.Conectados), FText::AsTime(Actualizado, EDateTimeStyle::Short));
}

void SNomosEquipo::Refrescar()
{
	if (Servicio->Estado() != ENomosEstado::Listo)
	{
		return;
	}
	struct FPar
	{
		TSharedPtr<FJsonValue> Equipo;
		TSharedPtr<FJsonValue> Reservas;
		int32 Faltan = 2;
		bool bFallo = false;
	};
	TSharedRef<FPar> Par = MakeShared<FPar>();
	TWeakPtr<SNomosEquipo> Yo = SharedThis(this);
	auto Juntar = [Yo, Par]
	{
		if (--Par->Faltan == 0)
		{
			if (TSharedPtr<SNomosEquipo> S = Yo.Pin())
			{
				S->Mostrar(Par->bFallo ? nullptr : Par->Equipo, Par->Reservas);
			}
		}
	};
	Servicio->Get(TEXT("/team"), [Par, Juntar](bool bOk, TSharedPtr<FJsonValue> Datos) { Par->Equipo = Datos; Par->bFallo |= !bOk; Juntar(); });
	Servicio->Get(TEXT("/leases"), [Par, Juntar](bool bOk, TSharedPtr<FJsonValue> Datos) { Par->Reservas = bOk ? Datos : nullptr; Juntar(); });
}

void SNomosEquipo::Mostrar(const TSharedPtr<FJsonValue>& Equipo, const TSharedPtr<FJsonValue>& MisReservas)
{
	const FDateTime Ahora = FDateTime::UtcNow();
	FNomosEquipo Nuevo;
	bError = !NomosDatos::LeerEquipo(Equipo, MisReservas, Ahora, Nuevo);
	if (bError)
	{
		return;
	}
	bLeido = true;
	Leido = MoveTemp(Nuevo);
	Actualizado = Ahora;
	Lista->ClearChildren();
	for (const FNomosPersona& Persona : Leido.Personas)
	{
		Lista->AddSlot().AutoHeight().Padding(0.f, 0.f, 0.f, 6.f)[Fila(Persona)];
	}
}

TSharedRef<SWidget> SNomosEquipo::Fila(const FNomosPersona& Persona)
{
	// al pasar el ratón: todas sus tareas en marcha, sus reservas y su última build
	FString Tip;
	for (const FNomosHaciendo& H : Persona.Haciendo)
	{
		Tip += TEXT("• ") + H.Titulo + (H.Ahora.IsEmpty() ? FString() : TEXT(" · ") + H.Ahora) + TEXT("\n");
	}
	if (Persona.Haciendo.IsEmpty())
	{
		Tip += LOCTEXT("SinNada", "Sin nada en marcha").ToString() + TEXT("\n");
	}
	if (!Persona.Reservas.IsEmpty())
	{
		Tip += LOCTEXT("Reserva", "Reserva: ").ToString() + NomosDatos::Lista(Persona.Reservas, 8) + TEXT("\n");
	}
	if (!Persona.Build.IsEmpty())
	{
		Tip += FText::Format(LOCTEXT("UltimaBuild", "Última build: {0}, {1}"), FText::FromString(Persona.Build),
			NomosDatos::HaceCuanto(Persona.BuildEn, FDateTime::UtcNow())).ToString() + TEXT("\n");
	}
	if (!Persona.bYo)
	{
		Tip += TEXT("\n") + LOCTEXT("ClicDerechoEquipo", "Clic derecho: mandarle un recado o pedirle una tarea.").ToString();
	}

	TArray<FString> Choques;
	for (const FString& Ruta : Persona.Choques)
	{
		Choques.Add(FPaths::GetBaseFilename(Ruta));
	}
	const FString Nombre = Persona.Nombre;
	TWeakPtr<SNomosEquipo> Yo = SharedThis(this);
	const bool bYo = Persona.bYo;

	return SNew(SBorder)
		.BorderImage(FAppStyle::GetBrush("Brushes.Panel"))
		.Padding(8.f)
		.ToolTipText(FText::FromString(Tip.TrimStartAndEnd()))
		.OnMouseButtonUp_Lambda([Yo, Nombre, bYo](const FGeometry&, const FPointerEvent& Evento)
		{
			TSharedPtr<SNomosEquipo> S = Yo.Pin();
			if (!S.IsValid() || bYo || Evento.GetEffectingButton() != EKeys::RightMouseButton)
			{
				return FReply::Unhandled();
			}
			NomosMenu(S.ToSharedRef(), Evento, [Yo, Nombre](FMenuBuilder& Menu)
			{
				Menu.AddMenuEntry(LOCTEXT("Recado", "Mandarle un recado"), LOCTEXT("RecadoTip", "Le llega a su Nomos"),
					FSlateIcon(FAppStyle::GetAppStyleSetName(), "Icons.Comment"),
					FUIAction(FExecuteAction::CreateLambda([Yo, Nombre]
					{
						NomosPedirTextos(FText::Format(LOCTEXT("RecadoPara", "Recado para {0}"), FText::FromString(Nombre)), {LOCTEXT("QueLeDices", "Qué le dices")},
							[Yo, Nombre](const TArray<FString>& Textos)
						{
							TSharedPtr<SNomosEquipo> S2 = Yo.Pin();
							if (!S2.IsValid() || Textos[0].IsEmpty())
							{
								return;
							}
							TSharedRef<FJsonObject> Cuerpo = MakeShared<FJsonObject>();
							Cuerpo->SetStringField(TEXT("para"), Nombre);
							Cuerpo->SetStringField(TEXT("texto"), Textos[0]);
							S2->Servicio->Post(TEXT("/team/recados"), Cuerpo, nullptr);
						});
					})));
				Menu.AddMenuEntry(LOCTEXT("PedirTarea", "Pedirle una tarea"), LOCTEXT("PedirTareaTip", "Le llega como tarea suya"),
					FSlateIcon(FAppStyle::GetAppStyleSetName(), "Icons.PlusCircle"),
					FUIAction(FExecuteAction::CreateLambda([Yo, Nombre]
					{
						NomosPedirTextos(FText::Format(LOCTEXT("TareaPara", "Tarea para {0}"), FText::FromString(Nombre)),
							{LOCTEXT("TituloTarea", "Título"), LOCTEXT("QueTarea", "Qué tiene que hacer")}, [Yo, Nombre](const TArray<FString>& Textos)
						{
							TSharedPtr<SNomosEquipo> S2 = Yo.Pin();
							if (!S2.IsValid() || Textos[0].IsEmpty() || Textos[1].IsEmpty())
							{
								return;
							}
							TSharedRef<FJsonObject> Cuerpo = MakeShared<FJsonObject>();
							Cuerpo->SetStringField(TEXT("para"), Nombre);
							Cuerpo->SetStringField(TEXT("title"), Textos[0]);
							Cuerpo->SetStringField(TEXT("que"), Textos[1]);
							S2->Servicio->Post(TEXT("/team/tareas"), Cuerpo, nullptr);
						});
					})));
			});
			return FReply::Handled();
		})
		[
			SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0.f, 0.f, 6.f, 0.f)
				[
					SNew(SImage)
					.Image(FAppStyle::GetBrush("Icons.FilledCircle"))
					.DesiredSizeOverride(FVector2D(10.f, 10.f))
					.ColorAndOpacity(FSlateColor(ColorDe(Persona.Estado)))
				]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
				[
					SNew(STextBlock)
					.Text(Persona.bYo ? FText::Format(LOCTEXT("Tu", "{0} (tú)"), FText::FromString(Persona.Nombre)) : FText::FromString(Persona.Nombre))
					.Font(FAppStyle::GetFontStyle("NormalFontBold"))
				]
				+ SHorizontalBox::Slot().FillWidth(1.f).VAlign(VAlign_Center).Padding(6.f, 0.f, 0.f, 0.f)
				[
					SNew(STextBlock).Text(FText::FromString(Persona.Frente)).ColorAndOpacity(FSlateColor::UseSubduedForeground())
				]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
				[
					SNew(STextBlock)
					.Text(NomosDatos::HaceCuanto(Persona.Latido, FDateTime::UtcNow()))
					.Font(FAppStyle::GetFontStyle("SmallFont"))
					.ColorAndOpacity(FSlateColor::UseSubduedForeground())
				]
			]
			+ SVerticalBox::Slot().AutoHeight().Padding(16.f, 2.f, 0.f, 0.f)
			[
				SNew(STextBlock).Text(NomosDatos::LineaHaciendo(Persona)).AutoWrapText(true)
			]
			+ SVerticalBox::Slot().AutoHeight().Padding(16.f, 2.f, 0.f, 0.f)
			[
				SNew(STextBlock)
				.Visibility(Choques.IsEmpty() ? EVisibility::Collapsed : EVisibility::Visible)
				.Text(FText::Format(LOCTEXT("TambienReserva", "también reserva {0}"), FText::FromString(NomosDatos::Lista(Choques, 3))))
				.ColorAndOpacity(FAppStyle::GetSlateColor("Colors.Warning"))
				.AutoWrapText(true)
			]
		];
}

#undef LOCTEXT_NAMESPACE
