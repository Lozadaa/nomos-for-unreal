#include "SNomosTareas.h"

#include "Framework/MultiBox/MultiBoxBuilder.h"
#include "NomosServicio.h"
#include "Styling/AppStyle.h"
#include "Widgets/Images/SImage.h"
#include "Widgets/Input/SButton.h"
#include "Widgets/Layout/SBorder.h"
#include "Widgets/Layout/SScrollBox.h"
#include "Widgets/Layout/SWidgetSwitcher.h"
#include "Widgets/SOverlay.h"
#include "Widgets/Text/STextBlock.h"
#include "Widgets/Views/STableRow.h"

#define LOCTEXT_NAMESPACE "NomosLive"

void SNomosTareas::Construct(const FArguments&, TSharedRef<FNomosServicio> InServicio)
{
	Servicio = InServicio;
	ChildSlot
	[
		SAssignNew(Paginas, SWidgetSwitcher)
		+ SWidgetSwitcher::Slot()
		[
			SNew(SOverlay)
			+ SOverlay::Slot()
			[
				SAssignNew(Vista, SListView<TSharedPtr<FNomosTarea>>)
				.ListItemsSource(&Tareas)
				.SelectionMode(ESelectionMode::Single)
				.OnGenerateRow(this, &SNomosTareas::Fila)
				.OnMouseButtonClick_Lambda([this](TSharedPtr<FNomosTarea> Tarea) { if (Tarea.IsValid()) { AbrirTarea(Tarea->Id); } })
				.OnContextMenuOpening(this, &SNomosTareas::MenuDeFila)
			]
			+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Center)
			[
				SNew(STextBlock)
				.Text_Lambda([this] { return Aviso; })
				.Visibility_Lambda([this] { return Aviso.IsEmpty() ? EVisibility::Collapsed : EVisibility::HitTestInvisible; })
				.ColorAndOpacity(FSlateColor::UseSubduedForeground())
			]
		]
		+ SWidgetSwitcher::Slot()
		[
			SNew(SScrollBox)
			+ SScrollBox::Slot()
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Left)
				[
					SNew(SButton)
					.ButtonStyle(FAppStyle::Get(), "SimpleButton")
					.ToolTipText(LOCTEXT("VolverTip", "Volver a la lista"))
					.OnClicked_Lambda([this] { Volver(); return FReply::Handled(); })
					[
						SNew(SHorizontalBox)
						+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
						[
							SNew(SImage).Image(FAppStyle::GetBrush("Icons.ArrowLeft")).ColorAndOpacity(FSlateColor::UseForeground())
						]
						+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(4.f, 0.f)
						[
							SNew(STextBlock).Text(LOCTEXT("Volver", "Volver"))
						]
					]
				]
				+ SVerticalBox::Slot().AutoHeight().Padding(0.f, 8.f)
				[
					SNew(STextBlock)
					.Text_Lambda([this] { return bDetalleListo ? FText::FromString(Detalle.Titulo) : LOCTEXT("Cargando", "Cargando…"); })
					.Font(FAppStyle::GetFontStyle("HeadingExtraSmall"))
					.AutoWrapText(true)
				]
				+ SVerticalBox::Slot().AutoHeight()
				[
					SNew(STextBlock)
					.Text_Lambda([this] { return bDetalleListo ? FText::Format(LOCTEXT("AhoraDetalle", "{0} · {1}"), NomosDatos::PalabraDeTarea(Detalle.Estado), FText::FromString(Detalle.Ahora)) : FText::GetEmpty(); })
					.ColorAndOpacity(FSlateColor::UseSubduedForeground())
					.AutoWrapText(true)
				]
				+ SVerticalBox::Slot().AutoHeight().Padding(0.f, 12.f, 0.f, 2.f)
				[
					SNew(STextBlock).Text(LOCTEXT("LoQuePide", "Lo que pide")).Font(FAppStyle::GetFontStyle("NormalFontBold"))
				]
				+ SVerticalBox::Slot().AutoHeight()
				[
					SNew(STextBlock).Text_Lambda([this] { return FText::FromString(Detalle.Spec); }).AutoWrapText(true)
				]
				+ SVerticalBox::Slot().AutoHeight().Padding(0.f, 12.f, 0.f, 2.f)
				[
					SNew(STextBlock).Text(LOCTEXT("Criterios", "Criterios")).Font(FAppStyle::GetFontStyle("NormalFontBold"))
				]
				+ SVerticalBox::Slot().AutoHeight()
				[
					SNew(STextBlock)
					.Text_Lambda([this]
					{
						FString Texto;
						for (const FString& C : Detalle.Criterios)
						{
							Texto += TEXT("• ") + C + TEXT("\n");
						}
						return FText::FromString(Texto.TrimEnd());
					})
					.AutoWrapText(true)
				]
			]
		]
	];
}

TSharedRef<ITableRow> SNomosTareas::Fila(TSharedPtr<FNomosTarea> Tarea, const TSharedRef<STableViewBase>& Tabla)
{
	const FString TareaId = Tarea->Id;
	TWeakPtr<SNomosTareas> Yo = SharedThis(this);
	auto Color = [Yo, TareaId]() -> TOptional<FLinearColor>
	{
		TSharedPtr<SNomosTareas> S = Yo.Pin();
		return S.IsValid() && S->ColorDeTarea ? S->ColorDeTarea(TareaId) : TOptional<FLinearColor>();
	};
	const FText Tip = Tarea->Ahora.IsEmpty() ? NomosDatos::PalabraDeTarea(Tarea->Estado)
		: FText::Format(LOCTEXT("FilaTip", "{0}\n{1}\nClic: ver detalle"), NomosDatos::PalabraDeTarea(Tarea->Estado), FText::FromString(Tarea->Ahora));
	return SNew(STableRow<TSharedPtr<FNomosTarea>>, Tabla)
		.ToolTipText(Tip)
		.Padding(FMargin(4.f, 3.f))
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0.f, 0.f, 6.f, 0.f)
			[
				SNew(SImage)
				.Image(FAppStyle::GetBrush("Icons.FilledCircle"))
				.DesiredSizeOverride(FVector2D(8.f, 8.f))
				.ColorAndOpacity_Lambda([Color] { const TOptional<FLinearColor> C = Color(); return FSlateColor(C.Get(FLinearColor::Transparent)); })
			]
			+ SHorizontalBox::Slot().FillWidth(1.f).VAlign(VAlign_Center)
			[
				SNew(STextBlock).Text(FText::FromString(Tarea->Titulo))
				.ColorAndOpacity(Tarea->Abierta() ? FSlateColor::UseForeground() : FSlateColor::UseSubduedForeground())
			]
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(8.f, 0.f, 0.f, 0.f)
			[
				SNew(STextBlock).Text(NomosDatos::PalabraDeTarea(Tarea->Estado))
				.Font(FAppStyle::GetFontStyle("SmallFont"))
				.ColorAndOpacity(FSlateColor::UseSubduedForeground())
			]
		];
}

TSharedPtr<SWidget> SNomosTareas::MenuDeFila()
{
	TArray<TSharedPtr<FNomosTarea>> Elegidas = Vista->GetSelectedItems();
	if (Elegidas.IsEmpty())
	{
		return nullptr;
	}
	const FString Id = Elegidas[0]->Id;
	FMenuBuilder Menu(true, nullptr);
	Menu.AddMenuEntry(LOCTEXT("VerDetalle", "Ver detalle"), LOCTEXT("VerDetalleTip", "Lo que pide, sus criterios y qué hace ahora"),
		FSlateIcon(FAppStyle::GetAppStyleSetName(), "Icons.Info"), FUIAction(FExecuteAction::CreateSP(this, &SNomosTareas::AbrirTarea, Id)));
	return Menu.MakeWidget();
}

void SNomosTareas::Refrescar()
{
	TWeakPtr<SNomosTareas> Yo = SharedThis(this);
	if (!Abierta.IsEmpty())
	{
		const FString Id = Abierta;
		Servicio->Get(TEXT("/tasks/") + Id, [Yo, Id](bool bOk, TSharedPtr<FJsonValue> Datos)
		{
			TSharedPtr<SNomosTareas> S = Yo.Pin();
			if (S.IsValid() && S->Abierta == Id && bOk)
			{
				S->MostrarDetalle(Datos);
			}
		});
		return;
	}
	Servicio->Get(TEXT("/tasks"), [Yo](bool bOk, TSharedPtr<FJsonValue> Datos)
	{
		if (TSharedPtr<SNomosTareas> S = Yo.Pin())
		{
			S->Mostrar(bOk ? Datos : nullptr);
		}
	});
}

void SNomosTareas::Mostrar(const TSharedPtr<FJsonValue>& Datos)
{
	TArray<FNomosTarea> Leidas;
	bError = !NomosDatos::LeerTareas(Datos, Leidas);
	if (bError)
	{
		Aviso = LOCTEXT("NoPude", "No pude leer Nomos");
		return;
	}
	Aviso = Leidas.IsEmpty() ? LOCTEXT("SinTareas", "Aún no hay tareas.") : FText::GetEmpty();
	FString NuevaFirma;
	for (const FNomosTarea& T : Leidas)
	{
		NuevaFirma += T.Id + T.Estado + T.Ahora + TEXT("|");
	}
	if (NuevaFirma == Firma)
	{
		return;
	}
	Firma = NuevaFirma;
	Tareas.Reset();
	for (FNomosTarea& T : Leidas)
	{
		Tareas.Add(MakeShared<FNomosTarea>(MoveTemp(T)));
	}
	Vista->RequestListRefresh();
}

TArray<FString> SNomosTareas::Orden() const
{
	TArray<FString> Ids;
	for (const TSharedPtr<FNomosTarea>& T : Tareas)
	{
		Ids.Add(T->Id);
	}
	return Ids;
}

void SNomosTareas::AbrirTarea(const FString& Id)
{
	Abierta = Id;
	bDetalleListo = false;
	Detalle = FNomosTarea();
	Paginas->SetActiveWidgetIndex(1);
	Refrescar();
}

void SNomosTareas::Volver()
{
	Abierta.Reset();
	Paginas->SetActiveWidgetIndex(0);
	Refrescar();
}

void SNomosTareas::MostrarDetalle(const TSharedPtr<FJsonValue>& Datos)
{
	FNomosTarea Leida;
	if (NomosDatos::LeerTarea(Datos, Leida))
	{
		Detalle = MoveTemp(Leida);
		bDetalleListo = true;
	}
}

#undef LOCTEXT_NAMESPACE
