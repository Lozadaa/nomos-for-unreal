#include "SNomosConversacion.h"

#include "Dom/JsonObject.h"
#include "Editor.h"
#include "Engine/Selection.h"
#include "Engine/World.h"
#include "GameFramework/Actor.h"
#include "NomosServicio.h"
#include "Styling/AppStyle.h"
#include "Widgets/Input/SHyperlink.h"
#include "Widgets/Input/SMultiLineEditableTextBox.h"
#include "Widgets/Layout/SBorder.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/Layout/SScrollBox.h"
#include "Widgets/SOverlay.h"
#include "Widgets/Text/STextBlock.h"

#define LOCTEXT_NAMESPACE "NomosLive"

void SNomosConversacion::Construct(const FArguments&, TSharedRef<FNomosServicio> InServicio)
{
	Servicio = InServicio;
	ChildSlot
	[
		SNew(SVerticalBox)
		+ SVerticalBox::Slot().FillHeight(1.f)
		[
			SNew(SOverlay)
			+ SOverlay::Slot()
			[
				SAssignNew(Lista, SScrollBox)
			]
			+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Center)
			[
				SNew(STextBlock)
				.Text_Lambda([this] { return Aviso; })
				.Visibility_Lambda([this] { return Aviso.IsEmpty() ? EVisibility::Collapsed : EVisibility::HitTestInvisible; })
				.ColorAndOpacity(FSlateColor::UseSubduedForeground())
			]
		]
		+ SVerticalBox::Slot().AutoHeight().Padding(0.f, 6.f, 0.f, 0.f)
		[
			SNew(SBox).MinDesiredHeight(54.f).MaxDesiredHeight(140.f)
			[
				SAssignNew(Caja, SMultiLineEditableTextBox)
				.HintText(LOCTEXT("Pidele", "Pídele algo a Nomos"))
				.ToolTipText(LOCTEXT("PideleTip", "Enter envía; Mayús+Enter, nueva línea. Va con el nivel abierto y lo que tengas seleccionado."))
				.AutoWrapText(true)
				.IsReadOnly_Lambda([this] { return bEnviando; })
				.OnKeyDownHandler(this, &SNomosConversacion::AlPulsarTecla)
			]
		]
	];
}

FReply SNomosConversacion::AlPulsarTecla(const FGeometry&, const FKeyEvent& Tecla)
{
	if ((Tecla.GetKey() == EKeys::Enter || Tecla.GetKey() == EKeys::Virtual_Accept) && !Tecla.IsShiftDown())
	{
		Enviar();
		return FReply::Handled();
	}
	return FReply::Unhandled();
}

void SNomosConversacion::Enviar()
{
	const FString Texto = Caja->GetText().ToString().TrimStartAndEnd();
	if (Texto.IsEmpty() || bEnviando)
	{
		return;
	}
	TSharedRef<FJsonObject> Contexto = MakeShared<FJsonObject>();
	TArray<TSharedPtr<FJsonValue>> Seleccion;
	if (GEditor)
	{
		if (UWorld* Mundo = GEditor->GetEditorWorldContext().World())
		{
			Contexto->SetStringField(TEXT("nivel"), Mundo->GetMapName());
		}
		for (FSelectionIterator It(GEditor->GetSelectedActorIterator()); It; ++It)
		{
			if (const AActor* Actor = Cast<AActor>(*It))
			{
				Seleccion.Add(MakeShared<FJsonValueString>(Actor->GetActorLabel()));
			}
		}
	}
	Contexto->SetArrayField(TEXT("seleccion"), Seleccion);
	TSharedRef<FJsonObject> Cuerpo = MakeShared<FJsonObject>();
	Cuerpo->SetStringField(TEXT("text"), Texto);
	Cuerpo->SetStringField(TEXT("origin"), TEXT("unreal"));
	Cuerpo->SetObjectField(TEXT("contexto"), Contexto);
	bEnviando = true;
	TWeakPtr<SNomosConversacion> Yo = SharedThis(this);
	Servicio->Post(TEXT("/messages"), Cuerpo, [Yo](bool bOk, TSharedPtr<FJsonValue>)
	{
		if (TSharedPtr<SNomosConversacion> S = Yo.Pin())
		{
			S->bEnviando = false;
			if (bOk)
			{
				S->Caja->SetText(FText::GetEmpty());
				S->Refrescar();
			}
			else
			{
				S->Aviso = LOCTEXT("NoEnviado", "No se pudo enviar. Sigue en la caja.");
			}
		}
	});
}

void SNomosConversacion::Refrescar()
{
	TWeakPtr<SNomosConversacion> Yo = SharedThis(this);
	Servicio->Get(TEXT("/messages"), [Yo](bool bOk, TSharedPtr<FJsonValue> Datos)
	{
		if (TSharedPtr<SNomosConversacion> S = Yo.Pin())
		{
			S->Mostrar(bOk ? Datos : nullptr);
		}
	});
}

void SNomosConversacion::Mostrar(const TSharedPtr<FJsonValue>& Datos)
{
	TArray<FNomosMensaje> Mensajes;
	bError = !NomosDatos::LeerMensajes(Datos, Mensajes);
	if (bError)
	{
		Aviso = LOCTEXT("NoPude", "No pude leer Nomos");
		return;
	}
	Aviso = Mensajes.IsEmpty() ? LOCTEXT("SinMensajes", "Aún no le has pedido nada.") : FText::GetEmpty();

	// se rehace solo si algo cambió, para no perder el desplazamiento
	FString NuevaFirma;
	for (const FNomosMensaje& M : Mensajes)
	{
		NuevaFirma += FString::Printf(TEXT("%s:%s:%d:%d|"), *M.Id, *M.Estado, M.Respuestas.Num(), M.Enlaces.Num());
	}
	if (NuevaFirma == Firma)
	{
		return;
	}
	Firma = NuevaFirma;
	Lista->ClearChildren();
	for (const FNomosMensaje& M : Mensajes)
	{
		TSharedRef<SVerticalBox> Cuerpo = SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(STextBlock).Text(FText::FromString(M.Texto)).AutoWrapText(true)
			]
			+ SVerticalBox::Slot().AutoHeight().Padding(0.f, 2.f, 0.f, 0.f)
			[
				SNew(STextBlock)
				.Text(M.De.IsEmpty() ? NomosDatos::PalabraDeMensaje(M.Estado)
					: FText::Format(LOCTEXT("DeOtro", "{0} · {1}"), FText::FromString(M.De), NomosDatos::PalabraDeMensaje(M.Estado)))
				.Font(FAppStyle::GetFontStyle("SmallFont"))
				.ColorAndOpacity(FSlateColor::UseSubduedForeground())
			];
		for (const FString& Respuesta : M.Respuestas)
		{
			Cuerpo->AddSlot().AutoHeight().Padding(12.f, 6.f, 0.f, 0.f)
			[
				SNew(SBorder)
				.BorderImage(FAppStyle::GetBrush("Brushes.Recessed"))
				.Padding(8.f)
				[
					SNew(STextBlock).Text(FText::FromString(Respuesta)).AutoWrapText(true)
				]
			];
		}
		TSet<FString> Vistas;
		for (const FNomosEnlace& Enlace : M.Enlaces)
		{
			if (Enlace.TareaId.IsEmpty() || Vistas.Contains(Enlace.TareaId))
			{
				continue;
			}
			Vistas.Add(Enlace.TareaId);
			const FString TareaId = Enlace.TareaId;
			const FText Etiqueta = Enlace.Tipo == TEXT("decision") ? LOCTEXT("EnlaceDecision", "Abrió una decisión")
				: Enlace.Tipo == TEXT("correction") ? LOCTEXT("EnlaceCorreccion", "Pidió una corrección") : LOCTEXT("EnlaceTarea", "Creó una tarea");
			TWeakPtr<SNomosConversacion> Yo = SharedThis(this);
			Cuerpo->AddSlot().AutoHeight().Padding(12.f, 4.f, 0.f, 0.f)
			[
				SNew(SHyperlink)
				.Text(Etiqueta)
				.ToolTipText(LOCTEXT("VerTarea", "Ver la tarea"))
				.OnNavigate_Lambda([Yo, TareaId]
				{
					TSharedPtr<SNomosConversacion> S = Yo.Pin();
					if (S.IsValid() && S->AlAbrirTarea)
					{
						S->AlAbrirTarea(TareaId);
					}
				})
			];
		}
		const FDateTime Creado = NomosDatos::Fecha(M.Creado);
		Lista->AddSlot().Padding(0.f, 0.f, 0.f, 6.f)
		[
			SNew(SBorder)
			.BorderImage(FAppStyle::GetBrush("Brushes.Panel"))
			.Padding(8.f)
			.ToolTipText(FText::Format(LOCTEXT("MensajeTip", "Enviado {0} · {1}"),
				FText::AsDateTime(Creado, EDateTimeStyle::Short, EDateTimeStyle::Short), NomosDatos::PalabraDeMensaje(M.Estado)))
			[
				Cuerpo
			]
		];
	}
	Lista->ScrollToEnd();
}

#undef LOCTEXT_NAMESPACE
