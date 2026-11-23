#include "SNomosTeEsperan.h"

#include "Dom/JsonObject.h"
#include "Framework/MultiBox/MultiBoxBuilder.h"
#include "NomosServicio.h"
#include "SNomosVentana.h"
#include "Styling/AppStyle.h"
#include "Widgets/Input/SButton.h"
#include "Widgets/Layout/SBorder.h"
#include "Widgets/Layout/SScrollBox.h"
#include "Widgets/Layout/SWrapBox.h"
#include "Widgets/SOverlay.h"
#include "Widgets/Text/STextBlock.h"

#define LOCTEXT_NAMESPACE "NomosLive"

void SNomosTeEsperan::Construct(const FArguments&, TSharedRef<FNomosServicio> InServicio)
{
	Servicio = InServicio;
	ChildSlot
	[
		SNew(SOverlay)
		+ SOverlay::Slot()
		[
			SNew(SScrollBox)
			+ SScrollBox::Slot()
			[
				SAssignNew(Lista, SVerticalBox)
			]
		]
		+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Center)
		[
			SNew(STextBlock)
			.Text_Lambda([this] { return Aviso; })
			.Visibility_Lambda([this] { return Aviso.IsEmpty() ? EVisibility::Collapsed : EVisibility::HitTestInvisible; })
			.ColorAndOpacity(FSlateColor::UseSubduedForeground())
		]
	];
}

void SNomosTeEsperan::Refrescar()
{
	struct FPar
	{
		TSharedPtr<FJsonValue> Decisiones;
		TSharedPtr<FJsonValue> Aprobaciones;
		int32 Faltan = 2;
		bool bFallo = false;
	};
	TSharedRef<FPar> Par = MakeShared<FPar>();
	TWeakPtr<SNomosTeEsperan> Yo = SharedThis(this);
	auto Juntar = [Yo, Par]
	{
		if (--Par->Faltan > 0)
		{
			return;
		}
		if (TSharedPtr<SNomosTeEsperan> S = Yo.Pin())
		{
			S->Mostrar(Par->bFallo ? nullptr : Par->Decisiones, Par->bFallo ? nullptr : Par->Aprobaciones);
		}
	};
	Servicio->Get(TEXT("/decisions?state=open"), [Par, Juntar](bool bOk, TSharedPtr<FJsonValue> Datos)
	{
		Par->Decisiones = Datos;
		Par->bFallo |= !bOk;
		Juntar();
	});
	Servicio->Get(TEXT("/approvals"), [Par, Juntar](bool bOk, TSharedPtr<FJsonValue> Datos)
	{
		Par->Aprobaciones = Datos;
		Par->bFallo |= !bOk;
		Juntar();
	});
}

void SNomosTeEsperan::Mostrar(const TSharedPtr<FJsonValue>& DatosDecisiones, const TSharedPtr<FJsonValue>& DatosAprobaciones)
{
	TArray<FNomosDecision> Decisiones;
	TArray<FNomosAprobacion> Aprobaciones;
	bError = !NomosDatos::LeerDecisiones(DatosDecisiones, Decisiones) || !NomosDatos::LeerAprobaciones(DatosAprobaciones, Aprobaciones);
	if (bError)
	{
		Aviso = LOCTEXT("NoPude", "No pude leer Nomos");
		return;
	}
	const int32 Antes = Cuenta();
	NumDecisiones = Decisiones.Num();
	NumAprobaciones = Aprobaciones.Num();
	Aviso = Cuenta() == 0 ? LOCTEXT("NadaEspera", "Nada te espera.") : FText::GetEmpty();
	if (Antes != Cuenta())
	{
		AlCambiar.ExecuteIfBound();
	}

	FString NuevaFirma;
	for (const FNomosDecision& D : Decisiones)
	{
		NuevaFirma += D.Id + TEXT("|");
	}
	for (const FNomosAprobacion& A : Aprobaciones)
	{
		NuevaFirma += A.Id + TEXT("|");
	}
	if (NuevaFirma == Firma)
	{
		return;
	}
	Firma = NuevaFirma;
	Lista->ClearChildren();
	Pintados.Reset();
	TWeakPtr<SNomosTeEsperan> Yo = SharedThis(this);

	for (const FNomosDecision& D : Decisiones)
	{
		TSharedRef<SWrapBox> Opciones = SNew(SWrapBox).UseAllottedSize(true).InnerSlotPadding(FVector2D(6.f, 6.f));
		TArray<bool>& Botones = Pintados.AddDefaulted_GetRef();
		for (const FNomosOpcion& Op : D.Opciones)
		{
			Botones.Add(Op.bRecomendada);
			const FString DecisionId = D.Id, OpcionId = Op.Id;
			Opciones->AddSlot()
			[
				SNew(SButton)
				.ButtonStyle(FAppStyle::Get(), Op.bRecomendada ? "PrimaryButton" : "Button")
				.Text(Op.bRecomendada ? FText::Format(LOCTEXT("Recomendada", "{0} (recomendada)"), FText::FromString(Op.Etiqueta)) : FText::FromString(Op.Etiqueta))
				.ToolTipText(FText::FromString(Op.Descripcion))
				.OnClicked_Lambda([Yo, DecisionId, OpcionId]
				{
					if (TSharedPtr<SNomosTeEsperan> S = Yo.Pin())
					{
						S->Resolver(DecisionId, OpcionId);
					}
					return FReply::Handled();
				})
			];
		}
		Lista->AddSlot().AutoHeight().Padding(0.f, 0.f, 0.f, 8.f)
		[
			SNew(SBorder)
			.BorderImage(FAppStyle::GetBrush("Brushes.Panel"))
			.Padding(8.f)
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight()
				[
					SNew(STextBlock).Text(LOCTEXT("Decision", "Decisión")).Font(FAppStyle::GetFontStyle("SmallFontBold"))
					.ColorAndOpacity(FSlateColor::UseSubduedForeground())
				]
				+ SVerticalBox::Slot().AutoHeight().Padding(0.f, 2.f, 0.f, 8.f)
				[
					SNew(STextBlock).Text(FText::FromString(D.Motivo)).AutoWrapText(true)
				]
				+ SVerticalBox::Slot().AutoHeight()
				[
					Opciones
				]
			]
		];
	}

	for (const FNomosAprobacion& A : Aprobaciones)
	{
		FString Tip = A.Resumen;
		for (const FString& F : A.Foco)
		{
			Tip += TEXT("\n• ") + F;
		}
		Tip += TEXT("\n\n") + LOCTEXT("ClicDerecho", "Clic derecho: aprobar o pedir cambios.").ToString();
		const FString Id = A.Id, Titulo = A.Titulo;
		Lista->AddSlot().AutoHeight().Padding(0.f, 0.f, 0.f, 8.f)
		[
			SNew(SBorder)
			.BorderImage(FAppStyle::GetBrush("Brushes.Panel"))
			.Padding(8.f)
			.ToolTipText(FText::FromString(Tip.TrimStartAndEnd()))
			.OnMouseButtonUp_Lambda([Yo, Id, Titulo](const FGeometry&, const FPointerEvent& Evento)
			{
				TSharedPtr<SNomosTeEsperan> S = Yo.Pin();
				if (!S.IsValid() || Evento.GetEffectingButton() != EKeys::RightMouseButton)
				{
					return FReply::Unhandled();
				}
				NomosMenu(S.ToSharedRef(), Evento, [S, Id, Titulo](FMenuBuilder& Menu)
				{
					Menu.AddMenuEntry(LOCTEXT("Aprobar", "Aprobar"), LOCTEXT("AprobarTip", "Sigue a integración"),
						FSlateIcon(FAppStyle::GetAppStyleSetName(), "Icons.Check"),
						FUIAction(FExecuteAction::CreateLambda([S, Id] { S->Aprobar(Id); })));
					Menu.AddMenuEntry(LOCTEXT("PedirCambios", "Pedir cambios"), LOCTEXT("PedirCambiosTip", "Di qué cambiar; vuelve al worker"),
						FSlateIcon(FAppStyle::GetAppStyleSetName(), "Icons.Edit"),
						FUIAction(FExecuteAction::CreateLambda([S, Id, Titulo] { S->PedirCambios(Id, Titulo); })));
				});
				return FReply::Handled();
			})
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight()
				[
					SNew(STextBlock).Text(LOCTEXT("PorAprobar", "Por aprobar")).Font(FAppStyle::GetFontStyle("SmallFontBold"))
					.ColorAndOpacity(FSlateColor::UseSubduedForeground())
				]
				+ SVerticalBox::Slot().AutoHeight().Padding(0.f, 2.f, 0.f, 0.f)
				[
					SNew(STextBlock).Text(FText::FromString(A.Titulo)).AutoWrapText(true)
				]
			]
		];
	}
}

void SNomosTeEsperan::Resolver(const FString& DecisionId, const FString& OpcionId)
{
	TSharedRef<FJsonObject> Cuerpo = MakeShared<FJsonObject>();
	Cuerpo->SetStringField(TEXT("optionId"), OpcionId);
	Cuerpo->SetStringField(TEXT("by"), TEXT("unreal"));
	TWeakPtr<SNomosTeEsperan> Yo = SharedThis(this);
	Servicio->Post(FString::Printf(TEXT("/decisions/%s/resolve"), *DecisionId), Cuerpo, [Yo](bool, TSharedPtr<FJsonValue>)
	{
		if (TSharedPtr<SNomosTeEsperan> S = Yo.Pin())
		{
			S->Refrescar();
		}
	});
}

void SNomosTeEsperan::Aprobar(const FString& Id)
{
	TWeakPtr<SNomosTeEsperan> Yo = SharedThis(this);
	Servicio->Post(FString::Printf(TEXT("/approvals/%s/approve"), *Id), MakeShared<FJsonObject>(), [Yo](bool, TSharedPtr<FJsonValue>)
	{
		if (TSharedPtr<SNomosTeEsperan> S = Yo.Pin())
		{
			S->Refrescar();
		}
	});
}

void SNomosTeEsperan::PedirCambios(const FString& Id, const FString& Titulo)
{
	TWeakPtr<SNomosTeEsperan> Yo = SharedThis(this);
	NomosPedirTextos(FText::Format(LOCTEXT("CambiosEn", "Cambios en «{0}»"), FText::FromString(Titulo)),
		{LOCTEXT("QueCambiar", "Qué hay que cambiar")}, [Yo, Id](const TArray<FString>& Textos)
	{
		TSharedPtr<SNomosTeEsperan> S = Yo.Pin();
		if (!S.IsValid() || Textos[0].IsEmpty())
		{
			return;
		}
		TSharedRef<FJsonObject> Cuerpo = MakeShared<FJsonObject>();
		Cuerpo->SetStringField(TEXT("text"), Textos[0]);
		S->Servicio->Post(FString::Printf(TEXT("/approvals/%s/changes"), *Id), Cuerpo, [Yo](bool, TSharedPtr<FJsonValue>)
		{
			if (TSharedPtr<SNomosTeEsperan> S2 = Yo.Pin())
			{
				S2->Refrescar();
			}
		});
	});
}

#undef LOCTEXT_NAMESPACE
