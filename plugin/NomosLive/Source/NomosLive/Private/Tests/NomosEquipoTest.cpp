#include "Misc/AutomationTest.h"

#if WITH_DEV_AUTOMATION_TESTS

#include "Misc/Paths.h"
#include "NomosDatos.h"
#include "NomosServicio.h"
#include "SNomosEquipo.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FNomosEquipoDatosTest, "Nomos.Equipo.Datos",
	EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FNomosEquipoDatosTest::RunTest(const FString&)
{
	TSharedRef<FNomosServicio> Servicio = MakeShared<FNomosServicio>(FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("NomosPruebasEquipo")));
	TSharedRef<SNomosEquipo> Equipo = SNew(SNomosEquipo, Servicio);

	// yo trabajando; Bea ausente y Ana conectada llegan en ese orden y salen al revés
	Equipo->Mostrar(NomosDatos::Parsear(TEXT(R"({"github":false,
		"me":{"id":"yo","name":"Richard","frente":"combate","estado":"trabajando","haciendo":[
			{"taskId":"t1","titulo":"Cámara","ahora":"Compila"},{"taskId":"t2","titulo":"HUD","ahora":"Revisión"}]},
		"peers":[
			{"id":"b","name":"Bea","frente":"audio","updatedAt":"2026-01-01T00:00:00Z","estado":"ausente","haciendo":[],"leases":[],"build":null,"tasks":[]},
			{"id":"a","name":"Ana","frente":"UI","updatedAt":"2026-11-23T10:00:00Z","estado":"conectado","haciendo":[],
			 "leases":[{"path":"Content/Mapas/L_Mapa.umap","taskId":"x","until":"","at":""}],"build":{"commit":"abcdef123","at":"2026-11-23T09:00:00Z"},"tasks":[]}]})")),
		NomosDatos::Parsear(TEXT(R"([{"path":"Content/Mapas/L_Mapa.umap","runId":"r","taskId":"t1"}])")));

	TestFalse(TEXT("leído"), Equipo->HayError());
	const TArray<FNomosPersona>& Personas = Equipo->Datos().Personas;
	if (TestEqual(TEXT("tres personas"), Personas.Num(), 3))
	{
		TestEqual(TEXT("orden"), Personas[0].Estado + TEXT(",") + Personas[1].Estado + TEXT(",") + Personas[2].Estado,
			FString(TEXT("trabajando,conectado,ausente")));
		TestTrue(TEXT("tú primero"), Personas[0].bYo);
		TestTrue(TEXT("dos tareas: la primera y «y 1 más»"), NomosDatos::LineaHaciendo(Personas[0]).ToString().EndsWith(TEXT("y 1 más")));
		TestTrue(TEXT("sin tareas: «Sin nada en marcha»"), NomosDatos::LineaHaciendo(Personas[2]).ToString() == TEXT("Sin nada en marcha"));
		TestEqual(TEXT("aviso de choque"), Personas[1].Choques.Num(), 1);
		TestEqual(TEXT("sin choque"), Personas[2].Choques.Num(), 0);
	}
	TestEqual(TEXT("conectados"), Equipo->Datos().Conectados, 2);
	TestFalse(TEXT("encendido"), Equipo->Apagado());

	// equipo apagado
	Equipo->Mostrar(NomosDatos::Parsear(TEXT(R"({"github":false,"me":null,"peers":[]})")), nullptr);
	TestTrue(TEXT("apagado"), Equipo->Apagado());
	return true;
}

#endif
