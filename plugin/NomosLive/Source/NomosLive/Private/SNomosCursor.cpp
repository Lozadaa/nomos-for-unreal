#include "SNomosCursor.h"

#include "NomosVivoSubsystem.h"
#include "Styling/AppStyle.h"
#include "Widgets/Images/SImage.h"
#include "Widgets/Layout/SBorder.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/SCanvas.h"
#include "Widgets/Text/STextBlock.h"

#define LOCTEXT_NAMESPACE "NomosLive"

void SNomosCursor::Construct(const FArguments& InArgs, const FString& InRunId)
{
	RunId = InRunId;
	const FString Id = RunId;
	auto Agente = [Id]() -> const FNomosAgenteVivo*
	{
		const UNomosVivoSubsystem* Vivo = UNomosVivoSubsystem::Get();
		return Vivo ? Vivo->Agente(Id) : nullptr;
	};
	auto Color = [Agente] { const FNomosAgenteVivo* A = Agente(); return A ? A->Datos.Color : FLinearColor::Gray; };
	TAttribute<float> Angulo = InArgs._Angulo;

	SetToolTipText(TAttribute<FText>::CreateLambda([Agente]
	{
		const FNomosAgenteVivo* A = Agente();
		const UNomosVivoSubsystem* Vivo = UNomosVivoSubsystem::Get();
		return A && Vivo ? Vivo->Tooltip(*A) : FText::GetEmpty();
	}));

	ChildSlot
	[
		SNew(SVerticalBox)
		+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Left)
		[
			SNew(SImage)
			.Image(FAppStyle::GetBrush("Icons.ArrowUp"))
			.DesiredSizeOverride(FVector2D(20.f, 20.f))
			.ColorAndOpacity_Lambda([Color] { return FSlateColor(Color()); })
			.RenderTransformPivot(FVector2D(0.5f, 0.5f))
			.RenderTransform_Lambda([Angulo]
			{
				return TOptional<FSlateRenderTransform>(FSlateRenderTransform(FQuat2D(FMath::DegreesToRadians(Angulo.Get()))));
			})
		]
		+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Left).Padding(10.f, 0.f, 0.f, 0.f)
		[
			SNew(SBorder)
			.BorderImage(FAppStyle::GetBrush("Brushes.White"))
			.BorderBackgroundColor_Lambda([Color] { return FSlateColor(Color()); })
			.Padding(FMargin(6.f, 2.f))
			[
				SNew(STextBlock)
				.Font(FAppStyle::GetFontStyle("SmallFontBold"))
				.ColorAndOpacity(FLinearColor::White)
				.ShadowOffset(FVector2D(1.f, 1.f))
				.ShadowColorAndOpacity(FLinearColor(0.f, 0.f, 0.f, 0.6f))
				.Text_Lambda([Agente]
				{
					const FNomosAgenteVivo* A = Agente();
					return A ? FText::Format(LOCTEXT("CursorNombre", "{0} · {1}"), FText::FromString(A->Datos.Nombre), FText::FromString(A->Datos.Rol)) : FText::GetEmpty();
				})
			]
		]
		+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Left).Padding(10.f, 2.f, 0.f, 0.f)
		[
			SNew(SBox).MaxDesiredWidth(260.f)
			[
				SNew(STextBlock)
				.Font(FAppStyle::GetFontStyle("SmallFont"))
				.ColorAndOpacity(FLinearColor::White)
				.ShadowOffset(FVector2D(1.f, 1.f))
				.ShadowColorAndOpacity(FLinearColor(0.f, 0.f, 0.f, 0.8f))
				.AutoWrapText(true)
				.Text_Lambda([Agente] { const FNomosAgenteVivo* A = Agente(); return A ? FText::FromString(A->Toque.Texto) : FText::GetEmpty(); })
			]
		]
	];
}

FReply SNomosCursor::OnMouseButtonDown(const FGeometry&, const FPointerEvent&)
{
	// se queda el clic: no selecciona nada del viewport que haya debajo
	return FReply::Handled();
}

FReply SNomosCursor::OnMouseButtonUp(const FGeometry&, const FPointerEvent& Evento)
{
	UNomosVivoSubsystem* Vivo = UNomosVivoSubsystem::Get();
	if (!Vivo)
	{
		return FReply::Unhandled();
	}
	if (Evento.GetEffectingButton() == EKeys::RightMouseButton)
	{
		Vivo->AbrirMenu(RunId, SharedThis(this), Evento);
	}
	else if (Evento.GetEffectingButton() == EKeys::LeftMouseButton)
	{
		Vivo->IrALoQueToca(RunId);
	}
	return FReply::Handled();
}

void SNomosCursorCapa::Construct(const FArguments&)
{
	SetVisibility(EVisibility::SelfHitTestInvisible);
	ChildSlot
	[
		SAssignNew(Lienzo, SCanvas)
		.Visibility(EVisibility::SelfHitTestInvisible)
	];
}

SNomosCursorCapa::FLugar SNomosCursorCapa::Calcular(const FString& RunId) const
{
	FLugar Lugar;
	const UNomosVivoSubsystem* Vivo = UNomosVivoSubsystem::Get();
	const FNomosAgenteVivo* A = Vivo ? Vivo->Agente(RunId) : nullptr;
	if (!A)
	{
		return Lugar;
	}
	const FVector2D Medio = Tamano * 0.5;
	FVector2D P(Medio.X + A->Ndc.X * Medio.X, Medio.Y - A->Ndc.Y * Medio.Y);
	Lugar.Angulo = -45.f;
	const FVector2D Min(8.f, 8.f), Max(Tamano.X - 170.f, Tamano.Y - 56.f);
	Lugar.bFuera = A->bDetras || P.X < Min.X || P.Y < Min.Y || P.X > Max.X || P.Y > Max.Y;
	if (Lugar.bFuera)
	{
		// pegado al borde más cercano, con la flecha apuntando hacia donde está
		FVector2D D = (P - Medio) * (A->bDetras ? -1.0 : 1.0);
		if (D.IsNearlyZero())
		{
			D = FVector2D(0.0, 1.0);
		}
		const double Escala = FMath::Min(D.X != 0 ? FMath::Abs((D.X > 0 ? Max.X - Medio.X : Medio.X - Min.X) / D.X) : DBL_MAX,
			D.Y != 0 ? FMath::Abs((D.Y > 0 ? Max.Y - Medio.Y : Medio.Y - Min.Y) / D.Y) : DBL_MAX);
		P = Medio + D * Escala;
		Lugar.Angulo = FMath::RadiansToDegrees(FMath::Atan2(D.X, -D.Y));
	}
	Lugar.Posicion = FVector2D(FMath::Clamp(P.X, Min.X, FMath::Max(Min.X, Max.X)), FMath::Clamp(P.Y, Min.Y, FMath::Max(Min.Y, Max.Y)));
	return Lugar;
}

void SNomosCursorCapa::Tick(const FGeometry& Geometria, const double Tiempo, const float Delta)
{
	SCompoundWidget::Tick(Geometria, Tiempo, Delta);
	Tamano = Geometria.GetLocalSize();
	for (const FString& Id : Actuales)
	{
		Lugares.Add(Id, Calcular(Id));
	}
}

void SNomosCursorCapa::Sincronizar(const TArray<FString>& RunIds)
{
	if (RunIds == Actuales)
	{
		return;
	}
	Actuales = RunIds;
	Lienzo->ClearChildren();
	for (const FString& Id : Actuales)
	{
		Lugares.Add(Id, Calcular(Id));
		TSharedRef<SNomosCursor> Cursor = SNew(SNomosCursor, Id)
			.Angulo_Lambda([this, Id] { const FLugar* L = Lugares.Find(Id); return L ? L->Angulo : -45.f; });
		TWeakPtr<SNomosCursor> Debil = Cursor;
		// el tamaño es el que pide el cursor: fuera de él, el ratón sigue llegando al viewport
		Lienzo->AddSlot()
			.Position_Lambda([this, Id] { const FLugar* L = Lugares.Find(Id); return L ? L->Posicion : FVector2D::ZeroVector; })
			.Size_Lambda([Debil] { TSharedPtr<SNomosCursor> C = Debil.Pin(); return C.IsValid() ? FVector2D(C->GetDesiredSize()) : FVector2D::ZeroVector; })
			[
				Cursor
			];
	}
}

#undef LOCTEXT_NAMESPACE
