#include "NomosPaso.h"

#include "Components/ActorComponent.h"
#include "Editor.h"
#include "Engine/Engine.h"
#include "Engine/Level.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Actor.h"
#include "Misc/TransactionObjectEvent.h"
#include "NomosLiveModule.h"
#include "NomosServicio.h"
#include "UObject/UObjectGlobals.h"

DEFINE_LOG_CATEGORY_STATIC(LogNomosPaso, Log, All);

void UNomosPasoLibrary::BeginPaso(const FString& RunId, const FString& Texto)
{
	FNomosPaso::Get().Begin(RunId, Texto);
}

void UNomosPasoLibrary::EndPaso()
{
	FNomosPaso::Get().End();
}

FNomosPaso& FNomosPaso::Get()
{
	static FNomosPaso Paso;
	return Paso;
}

FNomosPaso::FNomosPaso()
{
	Enviar = [](const TSharedRef<FJsonObject>& Lote)
	{
		if (FNomosLiveModule::EstaCargado())
		{
			FNomosLiveModule::Get().Servicio()->Post(TEXT("/vivo/toque"), Lote, nullptr);
		}
	};
}

UWorld* FNomosPaso::Mundo()
{
	return GEditor ? GEditor->GetEditorWorldContext().World() : nullptr;
}

void FNomosPaso::Begin(const FString& RunId, const FString& Texto)
{
	if (bAbierto)
	{
		End();
	}
	bAbierto = true;
	Run = RunId;
	Frase = Texto.Left(120);
	Tocados.Reset();
	Borrados.Reset();
	if (GEditor)
	{
		Transaccion = GEditor->BeginTransaction(TEXT("Nomos"), FText::FromString(TEXT("Nomos · ") + Frase), nullptr);
	}
	Foto(Mundo(), false);

	Ganchos.Add(FCoreUObjectDelegates::OnObjectPropertyChanged.AddLambda([this](UObject* Objeto, FPropertyChangedEvent&)
	{
		UE_LOG(LogNomosPaso, Verbose, TEXT("OnObjectPropertyChanged %s"), *GetPathNameSafe(Objeto));
		Anotar(Objeto);
	}));
	Ganchos.Add(FCoreUObjectDelegates::OnObjectTransacted.AddLambda([this](UObject* Objeto, const FTransactionObjectEvent&)
	{
		UE_LOG(LogNomosPaso, Verbose, TEXT("OnObjectTransacted %s"), *GetPathNameSafe(Objeto));
		Anotar(Objeto);
	}));
	if (GEngine)
	{
		Ganchos.Add(GEngine->OnLevelActorAdded().AddLambda([this](AActor* Actor)
		{
			UE_LOG(LogNomosPaso, Verbose, TEXT("OnLevelActorAdded %s"), *GetPathNameSafe(Actor));
			Anotar(Actor);
		}));
		Ganchos.Add(GEngine->OnLevelActorDeleted().AddLambda([this](AActor* Actor)
		{
			UE_LOG(LogNomosPaso, Verbose, TEXT("OnLevelActorDeleted %s"), *GetPathNameSafe(Actor));
			FNomosActorTocado Entrada;
			if (FNomosPaso::Entrada(Actor, Entrada))
			{
				Borrados.Add(Entrada.Ruta, Entrada);
			}
		}));
		Ganchos.Add(GEngine->OnActorMoved().AddLambda([this](AActor* Actor)
		{
			UE_LOG(LogNomosPaso, Verbose, TEXT("OnActorMoved %s"), *GetPathNameSafe(Actor));
			Anotar(Actor);
		}));
	}
	Temporizador = FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateRaw(this, &FNomosPaso::Tick), CadaCuanto);
}

void FNomosPaso::End()
{
	if (!bAbierto)
	{
		return;
	}
	FTSTicker::GetCoreTicker().RemoveTicker(Temporizador);
	Temporizador.Reset();
	// primero se cierra la transacción: OnObjectTransacted salta al cerrarla
	if (GEditor && Transaccion != INDEX_NONE)
	{
		GEditor->EndTransaction();
	}
	Transaccion = INDEX_NONE;
	Recoger();
	FCoreUObjectDelegates::OnObjectPropertyChanged.Remove(Ganchos[0]);
	FCoreUObjectDelegates::OnObjectTransacted.Remove(Ganchos[1]);
	if (GEngine && Ganchos.Num() == 5)
	{
		GEngine->OnLevelActorAdded().Remove(Ganchos[2]);
		GEngine->OnLevelActorDeleted().Remove(Ganchos[3]);
		GEngine->OnActorMoved().Remove(Ganchos[4]);
	}
	Ganchos.Reset();
	Transformaciones.Reset();
	bAbierto = false;
}

bool FNomosPaso::Tick(float)
{
	Recoger();
	return true;
}

void FNomosPaso::Anotar(UObject* Objeto)
{
	if (bAbierto && Objeto)
	{
		Tocados.Add(Objeto);
	}
}

void FNomosPaso::Foto(UWorld* World, bool bComparar)
{
	if (!World)
	{
		return;
	}
	for (TActorIterator<AActor> It(World); It; ++It)
	{
		AActor* Actor = *It;
		if (!IsValid(Actor) || Actor->HasAnyFlags(RF_Transient))
		{
			continue;
		}
		const FTransform Ahora = Actor->GetActorTransform();
		FTransform* Antes = Transformaciones.Find(Actor);
		if (bComparar && (!Antes || !Antes->Equals(Ahora, 0.01)))
		{
			Tocados.Add(Actor);
		}
		Transformaciones.Add(Actor, Ahora);
	}
}

bool FNomosPaso::Entrada(UObject* Objeto, FNomosActorTocado& Out)
{
	if (!IsValid(Objeto) || Objeto->IsTemplate() || Objeto->GetOutermost() == GetTransientPackage())
	{
		return false;
	}
	if (const UActorComponent* Componente = Cast<UActorComponent>(Objeto))
	{
		Objeto = Componente->GetOwner();
		if (!IsValid(Objeto))
		{
			return false;
		}
	}
	if (const AActor* Actor = Cast<AActor>(Objeto))
	{
		if (Actor->GetWorld() != Mundo() || Actor->HasAnyFlags(RF_Transient))
		{
			return false;
		}
		Out.Ruta = Actor->GetPathName();
		Out.Etiqueta = Actor->GetActorLabel();
		Actor->GetActorBounds(false, Out.Centro, Out.Extension, true);
		return true;
	}
	if (Objeto->IsAsset() && !Objeto->IsA<UWorld>())
	{
		// un asset: su paquete, sin caja
		Out.Ruta = Objeto->GetOutermost()->GetName();
		Out.Etiqueta = Objeto->GetName();
		Out.Centro = Out.Extension = FVector::ZeroVector;
		return true;
	}
	return false;
}

void FNomosPaso::Recoger()
{
	if (!bAbierto)
	{
		return;
	}
	UWorld* World = Mundo();
	Foto(World, true);

	TMap<FString, FNomosActorTocado> Lote = MoveTemp(Borrados);
	Borrados.Reset();
	for (const TWeakObjectPtr<UObject>& Debil : Tocados)
	{
		FNomosActorTocado Entrada;
		if (FNomosPaso::Entrada(Debil.Get(), Entrada))
		{
			Lote.Add(Entrada.Ruta, Entrada);
		}
	}
	Tocados.Reset();
	if (Lote.IsEmpty())
	{
		return;
	}

	auto Vector = [](const FVector& V)
	{
		return TArray<TSharedPtr<FJsonValue>>{MakeShared<FJsonValueNumber>(V.X), MakeShared<FJsonValueNumber>(V.Y), MakeShared<FJsonValueNumber>(V.Z)};
	};
	TArray<TSharedPtr<FJsonValue>> Actores;
	for (const TPair<FString, FNomosActorTocado>& Par : Lote)
	{
		if (Actores.Num() >= MaxActores)
		{
			break;
		}
		TSharedRef<FJsonObject> A = MakeShared<FJsonObject>();
		A->SetStringField(TEXT("ruta"), Par.Value.Ruta);
		A->SetStringField(TEXT("etiqueta"), Par.Value.Etiqueta);
		A->SetArrayField(TEXT("centro"), Vector(Par.Value.Centro));
		A->SetArrayField(TEXT("extension"), Vector(Par.Value.Extension));
		Actores.Add(MakeShared<FJsonValueObject>(A));
	}
	TSharedRef<FJsonObject> Cuerpo = MakeShared<FJsonObject>();
	Cuerpo->SetStringField(TEXT("runId"), Run);
	Cuerpo->SetStringField(TEXT("nivel"), World ? World->GetOutermost()->GetName() : FString());
	Cuerpo->SetStringField(TEXT("texto"), Frase);
	Cuerpo->SetArrayField(TEXT("actores"), Actores);
	Cuerpo->SetNumberField(TEXT("mas"), Lote.Num() - Actores.Num());
	if (Enviar)
	{
		Enviar(Cuerpo);
	}
}
