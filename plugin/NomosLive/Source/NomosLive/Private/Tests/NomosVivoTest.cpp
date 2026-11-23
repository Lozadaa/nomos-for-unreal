#include "Misc/AutomationTest.h"

#if WITH_DEV_AUTOMATION_TESTS

#include "Components/StaticMeshComponent.h"
#include "Editor.h"
#include "Engine/StaticMesh.h"
#include "Engine/StaticMeshActor.h"
#include "NomosVivoSubsystem.h"
#include "Subsystems/EditorActorSubsystem.h"

namespace
{
	FNomosToque ToqueSobre(const FString& RunId, const FString& Nivel, const AActor* Actor)
	{
		FNomosToque Toque;
		Toque.N = 1;
		Toque.RunId = RunId;
		Toque.Nivel = Nivel;
		Toque.Texto = TEXT("mueve la cámara");
		FNomosActorTocado& Tocado = Toque.Actores.AddDefaulted_GetRef();
		Tocado.Ruta = Actor ? Actor->GetPathName() : TEXT("/Game/Otro.Otro:PersistentLevel.Caja");
		Tocado.Etiqueta = TEXT("Caja");
		return Toque;
	}
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FNomosVivoToqueACursorTest, "Nomos.Vivo.ToqueACursor",
	EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FNomosVivoToqueACursorTest::RunTest(const FString&)
{
	UNomosVivoSubsystem* Vivo = UNomosVivoSubsystem::Get();
	UEditorActorSubsystem* Actores = GEditor ? GEditor->GetEditorSubsystem<UEditorActorSubsystem>() : nullptr;
	if (!TestNotNull(TEXT("subsistema vivo"), Vivo) || !TestNotNull(TEXT("subsistema de actores"), Actores))
	{
		return false;
	}
	AStaticMeshActor* Caja = Cast<AStaticMeshActor>(Actores->SpawnActorFromClass(AStaticMeshActor::StaticClass(), FVector(200, 0, 100)));
	if (!TestNotNull(TEXT("caja"), Caja))
	{
		return false;
	}
	Caja->GetStaticMeshComponent()->SetStaticMesh(LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube")));

	const double AdelantoAntes = Vivo->Adelanto;
	Vivo->RecibirToque(ToqueSobre(TEXT("prueba-cursor"), UNomosVivoSubsystem::NivelAbierto(), Caja));
	const FNomosAgenteVivo* Agente = Vivo->Agente(TEXT("prueba-cursor"));
	TestNotNull(TEXT("hay un agente con ese runId"), Agente);
	if (Agente)
	{
		TestTrue(TEXT("tiene cursor"), Vivo->TieneCursor(*Agente));
	}
	FVector Centro, Extension;
	Caja->GetActorBounds(false, Centro, Extension, true);
	const TArray<TPair<FBox, FLinearColor>> Cajas = Vivo->Cajas();
	const bool bCoincide = Cajas.ContainsByPredicate([&](const TPair<FBox, FLinearColor>& C)
	{
		return C.Key.GetCenter().Equals(Centro, 0.1) && C.Key.GetExtent().Equals(Extension, 0.1);
	});
	TestTrue(TEXT("su caja coincide con la del actor"), bCoincide);

	Vivo->Adelanto += 9.0;
	const bool bSigue = Vivo->Cajas().ContainsByPredicate([&](const TPair<FBox, FLinearColor>& C) { return C.Key.GetCenter().Equals(Centro, 0.1); });
	TestFalse(TEXT("a los 9 s la caja ya no se dibuja"), bSigue);

	Vivo->RecibirAgentes({});
	Vivo->Adelanto = AdelantoAntes;
	Actores->DestroyActor(Caja);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FNomosVivoOtroNivelTest, "Nomos.Vivo.OtroNivel",
	EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FNomosVivoOtroNivelTest::RunTest(const FString&)
{
	UNomosVivoSubsystem* Vivo = UNomosVivoSubsystem::Get();
	if (!TestNotNull(TEXT("subsistema vivo"), Vivo))
	{
		return false;
	}
	Vivo->RecibirToque(ToqueSobre(TEXT("prueba-otro"), TEXT("/Game/Mapas/L_Otro"), nullptr));
	const FNomosAgenteVivo* Agente = Vivo->Agente(TEXT("prueba-otro"));
	if (TestNotNull(TEXT("hay agente"), Agente))
	{
		TestFalse(TEXT("sin cursor"), Vivo->TieneCursor(*Agente));
		TestTrue(TEXT("la ficha dice dónde está"), Vivo->Ficha(*Agente).ToString().Contains(TEXT("en L_Otro")));
	}
	const double AdelantoAntes = Vivo->Adelanto;
	Vivo->Adelanto += 9.0;
	Vivo->RecibirAgentes({});
	Vivo->Adelanto = AdelantoAntes;
	return true;
}

#endif
