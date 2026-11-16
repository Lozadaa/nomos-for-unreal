#include "SemillaFichaUI.h"
#include "SemillaEstilo.h"
#include "Blueprint/UserWidget.h"
#include "Blueprint/WidgetTree.h"
#include "Components/Border.h"
#include "Components/Button.h"
#include "Components/CanvasPanelSlot.h"
#include "Components/HorizontalBox.h"
#include "Components/HorizontalBoxSlot.h"
#include "Components/Image.h"
#include "Components/PanelWidget.h"
#include "Components/ProgressBar.h"
#include "Components/SizeBox.h"
#include "Components/TextBlock.h"
#include "Components/VerticalBox.h"
#include "Components/VerticalBoxSlot.h"
#include "Containers/Ticker.h"
#include "Dom/JsonObject.h"
#include "HAL/FileManager.h"
#include "Materials/MaterialInterface.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

// SIN COMPILAR: escrito sin Unreal delante. Revisado contra las trampas conocidas (contorno de RoundedBox con
// OutlineSettings, FSlateFontInfo con UFont compuesto, margen 0 en las cajas redondeadas, materiales retenidos por
// propiedades UPROPERTY de los widgets). Primera compilación: revisar firmas de TryGet*Field y de UImage::GetBrush.

DEFINE_LOG_CATEGORY_STATIC(LogFichaUI, Log, All);

namespace
{
	using FJson = TSharedPtr<FJsonObject>;

	FString Ruta(const FString& Pantalla)
	{
		return FPaths::Combine(FPaths::ProjectContentDir(), TEXT("UI/Fichas"), Pantalla + TEXT(".json"));
	}

	FJson Leer(const FString& Pantalla)
	{
		FString Texto;
		FJson Obj;
		if (!FFileHelper::LoadFileToString(Texto, *Ruta(Pantalla))) return nullptr;
		if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Texto), Obj) || !Obj.IsValid())
		{
			UE_LOG(LogFichaUI, Warning, TEXT("Ficha %s ilegible: se deja el estilo que había"), *Pantalla);
			return nullptr;
		}
		return Obj;
	}

	// «#RGB», «#RRGGBB» o «#RRGGBBAA» en sRGB, como los escribe el editor; a lineal para Slate.
	FLinearColor Color(const FString& Hex) { return FLinearColor(FColor::FromHex(Hex)); }

	void AvisarUnaVez(const FString& Clave, const FString& Texto)
	{
		static TSet<FString> Dichos;
		if (Dichos.Contains(Clave)) return;
		Dichos.Add(Clave);
		UE_LOG(LogFichaUI, Warning, TEXT("%s"), *Texto);
	}

	UWidget* Buscar(UWidget* W, FName Id)
	{
		if (!W) return nullptr;
		if (W->GetFName() == Id) return W;
		if (UUserWidget* U = Cast<UUserWidget>(W))
		{
			if (U->WidgetTree)
			{
				if (UWidget* Dentro = U->WidgetTree->FindWidget(Id)) return Dentro;
				return Buscar(U->WidgetTree->RootWidget, Id);
			}
			return nullptr;
		}
		if (UPanelWidget* P = Cast<UPanelWidget>(W))
			for (int32 I = 0; I < P->GetChildrenCount(); ++I)
				if (UWidget* Hallado = Buscar(P->GetChildAt(I), Id)) return Hallado;
		return nullptr;
	}

	// Estado sobre la base: solo cambia lo que el estado trae.
	FJson Mezcla(const FJson& Base, const FJson& Extra)
	{
		FJson M = MakeShared<FJsonObject>();
		if (Base.IsValid()) M->Values = Base->Values;
		if (Extra.IsValid()) for (const auto& Par : Extra->Values) M->Values.Add(Par.Key, Par.Value);
		return M;
	}

	FJson Estado(const FJsonObject& Pieza, const TCHAR* Nombre)
	{
		const TSharedPtr<FJsonObject>* Estados = nullptr;
		const TSharedPtr<FJsonObject>* Uno = nullptr;
		const TSharedPtr<FJsonObject>* Base = nullptr;
		Pieza.TryGetObjectField(TEXT("estilo"), Base);
		if (Pieza.TryGetObjectField(TEXT("estados"), Estados) && (*Estados)->TryGetObjectField(Nombre, Uno))
			return Mezcla(Base ? *Base : FJson(), *Uno);
		return Base ? *Base : FJson(MakeShared<FJsonObject>());
	}

	FMargin Relleno(const FJsonObject& E, FMargin Si)
	{
		const TArray<TSharedPtr<FJsonValue>>* R = nullptr;
		if (!E.TryGetArrayField(TEXT("relleno"), R) || R->Num() != 4) return Si;
		return FMargin((*R)[0]->AsNumber(), (*R)[1]->AsNumber(), (*R)[2]->AsNumber(), (*R)[3]->AsNumber());
	}

	UMaterialInterface* Material(const FString& Nombre)
	{
		// mismo sitio que lista el catálogo del servicio (Content/UI/Materiales, sin subcarpetas)
		UMaterialInterface* M = LoadObject<UMaterialInterface>(nullptr, *FString::Printf(TEXT("/Game/UI/Materiales/%s.%s"), *Nombre, *Nombre));
		if (!M) AvisarUnaVez(TEXT("material:") + Nombre, FString::Printf(TEXT("Ficha: el material %s no está en /Game/UI/Materiales"), *Nombre));
		return M;
	}

	// Fondo, material, radio y borde sobre un pincel existente (conserva su textura si la ficha no trae material).
	FSlateBrush Caja(const FJsonObject& E, FSlateBrush B)
	{
		FString S;
		if (E.TryGetStringField(TEXT("fondo"), S))
		{
			B.TintColor = FSlateColor(Color(S));
			if (B.DrawAs == ESlateBrushDrawType::NoDrawType) B.DrawAs = ESlateBrushDrawType::Image;
		}
		if (E.TryGetStringField(TEXT("material"), S))
			if (UMaterialInterface* M = Material(S)) B.SetResourceObject(M);  // la propiedad del widget lo retiene
		double Radio = 0.0;
		const bool bRadio = E.TryGetNumberField(TEXT("radio"), Radio);
		const TSharedPtr<FJsonObject>* Borde = nullptr;
		const bool bBorde = E.TryGetObjectField(TEXT("borde"), Borde);
		if (bRadio || bBorde)
		{
			// Trampas: con margen distinto de 0 la caja se trata como 9-slice y el radio no sale; el contorno de un
			// RoundedBox va en OutlineSettings (ancho y color propios), no en el tinte.
			B.DrawAs = ESlateBrushDrawType::RoundedBox;
			B.Margin = FMargin(0.f);
			double Grosor = 0.0;
			FLinearColor ColorBorde = FLinearColor::Transparent;
			if (bBorde)
			{
				(*Borde)->TryGetNumberField(TEXT("grosor"), Grosor);
				if ((*Borde)->TryGetStringField(TEXT("color"), S)) ColorBorde = Color(S);
			}
			const float R = static_cast<float>(Radio);
			B.OutlineSettings = FSlateBrushOutlineSettings(FVector4(R, R, R, R), FSlateColor(ColorBorde), static_cast<float>(Grosor));
		}
		return B;
	}

	void Tamano(UWidget* W, const FJsonObject& E)
	{
		double Ancho = -1.0, Alto = -1.0;
		E.TryGetNumberField(TEXT("ancho"), Ancho);
		E.TryGetNumberField(TEXT("alto"), Alto);
		if (Ancho < 0.0 && Alto < 0.0) return;
		if (USizeBox* S = Cast<USizeBox>(W))
		{
			if (Ancho >= 0.0) S->SetWidthOverride(Ancho);
			if (Alto >= 0.0) S->SetHeightOverride(Alto);
		}
		else if (UCanvasPanelSlot* C = Cast<UCanvasPanelSlot>(W->Slot))
		{
			const FVector2D Antes = C->GetSize();
			C->SetSize(FVector2D(Ancho >= 0.0 ? Ancho : Antes.X, Alto >= 0.0 ? Alto : Antes.Y));
		}
		else AvisarUnaVez(TEXT("tam:") + W->GetName(), FString::Printf(TEXT("Ficha: %s no es SizeBox ni está en un Canvas; ancho/alto no se aplican"), *W->GetName()));
	}

	void Separacion(UWidget* W, const FJsonObject& E)
	{
		double Sep = 0.0;
		if (!E.TryGetNumberField(TEXT("separacion"), Sep)) return;
		UPanelWidget* P = Cast<UPanelWidget>(W);
		if (!P) return;
		for (int32 I = 0; I + 1 < P->GetChildrenCount(); ++I)
		{
			UPanelSlot* Slot = P->GetChildAt(I)->Slot;
			if (UVerticalBoxSlot* V = Cast<UVerticalBoxSlot>(Slot)) V->SetPadding(FMargin(0.f, 0.f, 0.f, Sep));
			else if (UHorizontalBoxSlot* H = Cast<UHorizontalBoxSlot>(Slot)) H->SetPadding(FMargin(0.f, 0.f, Sep, 0.f));
		}
	}

	void Texto(UTextBlock* T, const FJsonObject& E)
	{
		FSlateFontInfo F = T->GetFont();
		FString S;
		double Tam = F.Size;
		E.TryGetNumberField(TEXT("tamanoLetra"), Tam);
		// FSlateFontInfo con UFont compuesto en C++ sobre el FontFace (SemillaEstilo): nítido en Shipping
		if (E.TryGetStringField(TEXT("fuente"), S)) F = SemillaEstilo::FuenteDe(S, static_cast<float>(Tam));
		F.Size = static_cast<float>(Tam);
		T->SetFont(F);
		if (E.TryGetStringField(TEXT("color"), S)) T->SetColorAndOpacity(FSlateColor(Color(S)));
		const TSharedPtr<FJsonObject>* Sombra = nullptr;
		if (E.TryGetObjectField(TEXT("sombra"), Sombra))
		{
			double X = 0.0, Y = 0.0;
			(*Sombra)->TryGetNumberField(TEXT("x"), X);
			(*Sombra)->TryGetNumberField(TEXT("y"), Y);
			T->SetShadowOffset(FVector2D(X, Y));
			if ((*Sombra)->TryGetStringField(TEXT("color"), S)) T->SetShadowColorAndOpacity(Color(S));
		}
		if (E.HasField(TEXT("peso"))) AvisarUnaVez(TEXT("peso:") + T->GetName(), TEXT("Ficha: «peso» de letra aún no se aplica (elige otra fuente)"));
	}

	void Pieza(UWidget* Raiz, const FJsonObject& P, const FString& Pantalla)
	{
		FString Id;
		P.TryGetStringField(TEXT("id"), Id);
		UWidget* W = Buscar(Raiz, FName(*Id));
		if (!W) AvisarUnaVez(Pantalla + TEXT(":") + Id, FString::Printf(TEXT("Ficha %s: no hay widget llamado %s; se sigue con el resto"), *Pantalla, *Id));
		else
		{
			const FJson E = Estado(P, TEXT("normal"));
			Tamano(W, *E);
			Separacion(W, *E);
			double Opacidad = 1.0;
			if (E->TryGetNumberField(TEXT("opacidad"), Opacidad)) W->SetRenderOpacity(static_cast<float>(Opacidad));
			if (UTextBlock* T = Cast<UTextBlock>(W)) Texto(T, *E);
			else if (UButton* B = Cast<UButton>(W))
			{
				// los estados de la ficha son los del botón: encima, pulsado y apagado (el foco de mando usa «encima»)
				FButtonStyle Estilo = B->GetStyle();
				Estilo.Normal = Caja(*E, Estilo.Normal);
				Estilo.Hovered = Caja(*Estado(P, TEXT("encima")), Estilo.Hovered);
				Estilo.Pressed = Caja(*Estado(P, TEXT("pulsado")), Estilo.Pressed);
				Estilo.Disabled = Caja(*Estado(P, TEXT("apagado")), Estilo.Disabled);
				Estilo.NormalPadding = Relleno(*E, Estilo.NormalPadding);
				Estilo.PressedPadding = Relleno(*Estado(P, TEXT("pulsado")), Estilo.PressedPadding);
				B->SetStyle(Estilo);
			}
			else if (UBorder* Bo = Cast<UBorder>(W))
			{
				Bo->SetBrush(Caja(*E, Bo->Background));
				Bo->SetPadding(Relleno(*E, Bo->GetPadding()));
			}
			else if (UImage* I = Cast<UImage>(W)) I->SetBrush(Caja(*E, I->GetBrush()));
			else if (UProgressBar* Barra = Cast<UProgressBar>(W))
			{
				FProgressBarStyle Estilo = Barra->GetWidgetStyle();
				Estilo.BackgroundImage = Caja(*E, Estilo.BackgroundImage);
				Barra->SetWidgetStyle(Estilo);
				FString S;
				if (E->TryGetStringField(TEXT("color"), S)) Barra->SetFillColorAndOpacity(Color(S));
			}
		}
		const TArray<TSharedPtr<FJsonValue>>* Hijos = nullptr;
		if (P.TryGetArrayField(TEXT("hijos"), Hijos))
			for (const TSharedPtr<FJsonValue>& H : *Hijos)
				if (const TSharedPtr<FJsonObject> O = H->AsObject()) Pieza(Raiz, *O, Pantalla);
	}

#if !UE_BUILD_SHIPPING
	// Vigilancia: cada medio segundo mira la fecha de las fichas aplicadas y las vuelve a aplicar si cambió.
	struct FVigilada { TWeakObjectPtr<UWidget> Raiz; FString Pantalla; FDateTime Fecha; };
	TArray<FVigilada>& Vigiladas() { static TArray<FVigilada> V; return V; }

	bool Vigilar(float)
	{
		TArray<FVigilada>& V = Vigiladas();
		V.RemoveAll([](const FVigilada& X) { return !X.Raiz.IsValid(); });
		for (FVigilada& X : V)
		{
			const FDateTime Ahora = IFileManager::Get().GetTimeStamp(*Ruta(X.Pantalla));
			if (Ahora == X.Fecha) continue;
			X.Fecha = Ahora;
			if (const FJson F = Leer(X.Pantalla))
			{
				const TSharedPtr<FJsonObject>* Raiz = nullptr;
				if (F->TryGetObjectField(TEXT("raiz"), Raiz)) Pieza(X.Raiz.Get(), **Raiz, X.Pantalla);
				UE_LOG(LogFichaUI, Log, TEXT("Ficha %s aplicada de nuevo"), *X.Pantalla);
			}
		}
		return true;
	}

	void Vigila(UWidget* Raiz, const FString& Pantalla)
	{
		static FTSTicker::FDelegateHandle Tic = FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateStatic(&Vigilar), 0.5f);
		for (const FVigilada& X : Vigiladas()) if (X.Raiz.Get() == Raiz && X.Pantalla == Pantalla) return;
		Vigiladas().Add({Raiz, Pantalla, IFileManager::Get().GetTimeStamp(*Ruta(Pantalla))});
	}
#endif
}

void USemillaFichaUI::Aplicar(UWidget* Raiz, const FString& Pantalla)
{
	if (!Raiz) return;
#if !UE_BUILD_SHIPPING
	Vigila(Raiz, Pantalla);
#endif
	const FJson F = Leer(Pantalla);
	if (!F.IsValid()) return;  // sin ficha: el widget escrito a mano sigue como estaba
	const TSharedPtr<FJsonObject>* RaizFicha = nullptr;
	if (F->TryGetObjectField(TEXT("raiz"), RaizFicha)) Pieza(Raiz, **RaizFicha, Pantalla);
}
