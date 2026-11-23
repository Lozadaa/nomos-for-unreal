#include "Misc/AutomationTest.h"

#if WITH_DEV_AUTOMATION_TESTS

#include "Misc/Paths.h"
#include "NomosDatos.h"
#include "NomosServicio.h"
#include "SNomosConversacion.h"
#include "SNomosTareas.h"
#include "SNomosTeEsperan.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FNomosVentanaDatosTest, "Nomos.Ventana.Datos",
	EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FNomosVentanaDatosTest::RunTest(const FString&)
{
	TSharedRef<FNomosServicio> Servicio = MakeShared<FNomosServicio>(FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("NomosPruebasVentana")));

	// abiertas antes que hechas, y por prioridad
	TSharedRef<SNomosTareas> Tareas = SNew(SNomosTareas, Servicio);
	Tareas->Mostrar(NomosDatos::Parsear(TEXT(R"([
		{"id":"hecha","title":"Ya está","state":"done","priority":9,"createdAt":"2026-11-01T00:00:00Z"},
		{"id":"baja","title":"Poco urgente","state":"pendiente","priority":0,"createdAt":"2026-11-02T00:00:00Z"},
		{"id":"alta","title":"Urgente","state":"implementando","priority":5,"createdAt":"2026-11-03T00:00:00Z","ahora":"Compila el editor"}
	])")));
	TestFalse(TEXT("tareas leídas"), Tareas->HayError());
	TestEqual(TEXT("orden de tareas"), FString::Join(Tareas->Orden(), TEXT(",")), FString(TEXT("alta,baja,hecha")));

	// una Decisión con tres opciones: tres botones, la recomendada resaltada
	TSharedRef<SNomosTeEsperan> TeEsperan = SNew(SNomosTeEsperan, Servicio);
	TeEsperan->Mostrar(NomosDatos::Parsear(TEXT(R"([
		{"id":"d1","taskId":"t1","reason":"¿Qué cámara?","state":"open","options":[
			{"id":"a","label":"Alta","description":"Más vista"},
			{"id":"b","label":"Media","description":"Equilibrada","recommended":true},
			{"id":"c","label":"Baja","description":"Más cerca"}]}
	])")), NomosDatos::Parsear(TEXT(R"({"pending":1,"items":[{"id":"ap1","taskId":"t2","state":"pending","title":"HUD","summary":"Barra de vida","focus":["contraste"]}]})")));
	TestFalse(TEXT("te esperan leído"), TeEsperan->HayError());
	if (TestEqual(TEXT("una decisión pintada"), TeEsperan->Botones().Num(), 1))
	{
		const TArray<bool>& Botones = TeEsperan->Botones()[0];
		TestEqual(TEXT("tres botones"), Botones.Num(), 3);
		TestTrue(TEXT("solo la recomendada resaltada"), Botones.Num() == 3 && !Botones[0] && Botones[1] && !Botones[2]);
	}
	TestEqual(TEXT("contador: decisión y aprobación"), TeEsperan->Cuenta(), 2);

	// JSON mal formado: «No pude leer Nomos» sin romper nada
	Tareas->Mostrar(NomosDatos::Parsear(TEXT("{malo")));
	TestTrue(TEXT("tareas con error"), Tareas->HayError());
	TSharedRef<SNomosConversacion> Conversacion = SNew(SNomosConversacion, Servicio);
	Conversacion->Mostrar(NomosDatos::Parsear(TEXT("[{\"sin\":\"id\"}]")));
	TestTrue(TEXT("conversación con error"), Conversacion->HayError());
	TeEsperan->Mostrar(nullptr, nullptr);
	TestTrue(TEXT("te esperan con error"), TeEsperan->HayError());
	return true;
}

#endif
