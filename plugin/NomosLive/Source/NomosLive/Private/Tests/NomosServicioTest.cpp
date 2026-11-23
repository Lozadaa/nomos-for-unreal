#include "Misc/AutomationTest.h"

#if WITH_DEV_AUTOMATION_TESTS

#include "HAL/FileManager.h"
#include "HttpModule.h"
#include "HttpManager.h"
#include "Misc/FileHelper.h"
#include "Misc/Guid.h"
#include "Misc/Paths.h"
#include "NomosServicio.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FNomosServicioEstadosTest, "Nomos.Servicio.Estados",
	EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FNomosServicioEstadosTest::RunTest(const FString&)
{
	const FString Raiz = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("NomosPruebas"), FGuid::NewGuid().ToString());
	IFileManager::Get().MakeDirectory(*Raiz, true);

	// sin Tools/Nomos
	TSharedRef<FNomosServicio> Sin = MakeShared<FNomosServicio>(Raiz);
	Sin->Comprobar();
	TestTrue(TEXT("sin Tools/Nomos: SinNomos"), Sin->Estado() == ENomosEstado::SinNomos);

	// con la carpeta y sin service.json
	IFileManager::Get().MakeDirectory(*FPaths::Combine(Raiz, TEXT("Tools"), TEXT("Nomos")), true);
	TSharedRef<FNomosServicio> SinJson = MakeShared<FNomosServicio>(Raiz);
	SinJson->Comprobar();
	TestTrue(TEXT("sin service.json: Parado"), SinJson->Estado() == ENomosEstado::Parado);

	// service.json que apunta a un puerto cerrado: Parado en menos de 3 s
	FFileHelper::SaveStringToFile(TEXT("{\"pid\":1,\"port\":9,\"token\":\"x\",\"startedAt\":\"2026-01-01T00:00:00Z\"}"),
		*FPaths::Combine(Raiz, TEXT(".nomos"), TEXT("service.json")));
	TSharedRef<FNomosServicio> Cerrado = MakeShared<FNomosServicio>(Raiz);
	bool bCambio = false;
	Cerrado->AlCambiarEstado.AddLambda([&bCambio] { bCambio = true; });
	const double Inicio = FPlatformTime::Seconds();
	Cerrado->Comprobar();
	TestTrue(TEXT("está comprobando"), Cerrado->Comprobando());
	while (Cerrado->Comprobando() && FPlatformTime::Seconds() - Inicio < 5.0)
	{
		FHttpModule::Get().GetHttpManager().Tick(0.01f);
		FPlatformProcess::Sleep(0.01f);
	}
	const double Segundos = FPlatformTime::Seconds() - Inicio;
	TestFalse(TEXT("la comprobación terminó"), Cerrado->Comprobando());
	TestTrue(TEXT("puerto cerrado: Parado"), Cerrado->Estado() == ENomosEstado::Parado);
	TestTrue(FString::Printf(TEXT("en menos de 3 s (%.2f)"), Segundos), Segundos < 3.0);

	IFileManager::Get().DeleteDirectory(*Raiz, false, true);
	return true;
}

#endif
