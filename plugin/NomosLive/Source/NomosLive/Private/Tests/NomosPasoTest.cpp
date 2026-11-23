#include "Misc/AutomationTest.h"

#if WITH_DEV_AUTOMATION_TESTS

#include "Components/StaticMeshComponent.h"
#include "Editor.h"
#include "Engine/StaticMesh.h"
#include "Engine/StaticMeshActor.h"
#include "NomosPaso.h"
#include "Subsystems/EditorActorSubsystem.h"

namespace
{
	/** Abre un paso que se queda con los lotes en vez de enviarlos. */
	struct FPasoDePrueba
	{
		TArray<TSharedRef<FJsonObject>> Lotes;
		TFunction<void(const TSharedRef<FJsonObject>&)> Antes;
		FPasoDePrueba(const FString& Texto)
		{
			Antes = FNomosPaso::Get().Enviar;
			FNomosPaso::Get().Enviar = [this](const TSharedRef<FJsonObject>& Lote) { Lotes.Add(Lote); };
			FNomosPaso::Get().Begin(TEXT("prueba"), Texto);
		}
		~FPasoDePrueba()
		{
			FNomosPaso::Get().End();
			FNomosPaso::Get().Enviar = Antes;
		}
		void Cerrar() { FNomosPaso::Get().End(); }
	};

	AStaticMeshActor* Cubo(UEditorActorSubsystem* Actores, const FVector& Donde)
	{
		AStaticMeshActor* Actor = Cast<AStaticMeshActor>(Actores->SpawnActorFromClass(AStaticMeshActor::StaticClass(), Donde));
		if (Actor)
		{
			Actor->GetStaticMeshComponent()->SetStaticMesh(LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube")));
		}
		return Actor;
	}
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FNomosPasoRecogeTest, "Nomos.Paso.RecogeLoTocado",
	EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FNomosPasoRecogeTest::RunTest(const FString&)
{
	UEditorActorSubsystem* Actores = GEditor ? GEditor->GetEditorSubsystem<UEditorActorSubsystem>() : nullptr;
	if (!TestNotNull(TEXT("subsistema de actores"), Actores))
	{
		return false;
	}
	AStaticMeshActor* Movido = Cubo(Actores, FVector(0, 0, 500));
	if (!TestNotNull(TEXT("actor de partida"), Movido))
	{
		return false;
	}
	const FVector Antes = Movido->GetActorLocation();
	AStaticMeshActor* Nuevo = nullptr;
	TArray<TSharedRef<FJsonObject>> Lotes;
	{
		FPasoDePrueba Paso(TEXT("mueve uno y crea otro"));
		Movido->Modify();
		Movido->GetRootComponent()->Modify();
		Movido->SetActorLocation(Antes + FVector(300, 0, 0));
		Nuevo = Cubo(Actores, FVector(0, 300, 500));
		Paso.Cerrar();
		Lotes = Paso.Lotes;
	}

	TMap<FString, double> Tamanos;
	for (const TSharedRef<FJsonObject>& Lote : Lotes)
	{
		for (const TSharedPtr<FJsonValue>& V : Lote->GetArrayField(TEXT("actores")))
		{
			const TSharedPtr<FJsonObject> A = V->AsObject();
			const TArray<TSharedPtr<FJsonValue>>& E = A->GetArrayField(TEXT("extension"));
			Tamanos.Add(A->GetStringField(TEXT("ruta")), E.Num() == 3 ? E[0]->AsNumber() + E[1]->AsNumber() + E[2]->AsNumber() : 0.0);
		}
	}
	TestTrue(TEXT("hubo al menos un lote"), Lotes.Num() > 0);
	TestTrue(TEXT("recoge el movido con caja"), Tamanos.FindRef(Movido->GetPathName()) > 0);
	TestTrue(TEXT("recoge el creado con caja"), Nuevo && Tamanos.FindRef(Nuevo->GetPathName()) > 0);

	// un solo Deshacer devuelve el nivel a como estaba
	GEditor->UndoTransaction();
	TestTrue(TEXT("el creado desaparece"), !IsValid(Nuevo));
	TestTrue(TEXT("el movido vuelve"), Movido->GetActorLocation().Equals(Antes, 0.1));

	Actores->DestroyActor(Movido);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FNomosPasoMuchosTest, "Nomos.Paso.MuchosActores",
	EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FNomosPasoMuchosTest::RunTest(const FString&)
{
	UEditorActorSubsystem* Actores = GEditor ? GEditor->GetEditorSubsystem<UEditorActorSubsystem>() : nullptr;
	if (!TestNotNull(TEXT("subsistema de actores"), Actores))
	{
		return false;
	}
	TArray<TSharedRef<FJsonObject>> Lotes;
	{
		FPasoDePrueba Paso(TEXT("crea mil"));
		for (int32 I = 0; I < 1000; ++I)
		{
			Actores->SpawnActorFromClass(AStaticMeshActor::StaticClass(), FVector(I * 10.0, 0, -5000));
		}
		Paso.Cerrar();
		Lotes = Paso.Lotes;
	}
	int32 Total = 0;
	bool bTodosCaben = Lotes.Num() > 0;
	for (const TSharedRef<FJsonObject>& Lote : Lotes)
	{
		const int32 N = Lote->GetArrayField(TEXT("actores")).Num();
		bTodosCaben &= N <= FNomosPaso::MaxActores;
		Total += N + static_cast<int32>(Lote->GetNumberField(TEXT("mas")));
	}
	TestTrue(TEXT("lotes de 50 como mucho"), bTodosCaben);
	TestTrue(FString::Printf(TEXT("con «mas», los mil (%d)"), Total), Total >= 1000);
	GEditor->UndoTransaction();
	return true;
}

#endif
