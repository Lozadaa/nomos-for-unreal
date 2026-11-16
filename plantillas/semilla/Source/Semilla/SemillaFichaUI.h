#pragma once

#include "CoreMinimal.h"
#include "UObject/Object.h"
#include "SemillaFichaUI.generated.h"

class UWidget;

// Ficha de pantalla (Content/UI/Fichas/<Pantalla>.json, la escribe el editor del panel de Nomos): tamaños, relleno,
// fuente, colores, radio y borde, opacidad y material de cada pieza, por el nombre del widget. El juego la aplica sin
// recompilar; fuera de Shipping vigila el archivo y la vuelve a aplicar al cambiar. Sin ficha, el widget queda como está.
UCLASS()
class SEMILLA_API USemillaFichaUI : public UObject
{
	GENERATED_BODY()
public:
	// Llamar al terminar de construir el widget (RebuildWidget / NativeConstruct). Un id que no existe se anota una vez.
	static void Aplicar(UWidget* Raiz, const FString& Pantalla);
};
