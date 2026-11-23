#pragma once

#include "CoreMinimal.h"
#include "Containers/Ticker.h"
#include "Dom/JsonObject.h"
#include "Kismet/BlueprintFunctionLibrary.h"
#include "NomosPaso.generated.h"

class AActor;
class UWorld;

/** Visible desde Python como `unreal.NomosPasoLibrary.begin_paso(run, texto)` y `end_paso()`. */
UCLASS()
class UNomosPasoLibrary : public UBlueprintFunctionLibrary
{
	GENERATED_BODY()

public:
	/** Abre una transacción «Nomos · <Texto>» y empieza a recoger lo que se toca. Cierra antes el paso que hubiera abierto. */
	UFUNCTION(BlueprintCallable, Category = "Nomos")
	static void BeginPaso(const FString& RunId, const FString& Texto);

	/** Cierra la transacción (un Ctrl+Z lo deshace entero) y publica el último lote. */
	UFUNCTION(BlueprintCallable, Category = "Nomos")
	static void EndPaso();
};

struct FNomosActorTocado
{
	FString Ruta;
	FString Etiqueta;
	FVector Centro = FVector::ZeroVector;
	FVector Extension = FVector::ZeroVector;
};

/**
 * El paso abierto en este editor. Recoge lo tocado con los delegados del editor y, por si alguno no salta (un
 * SetActorLocation sin Modify), comparando la transformación de cada actor con la de la última vez.
 * Cada 250 ms publica `POST /vivo/toque` con lo nuevo; sin cambios, no envía.
 */
class FNomosPaso
{
public:
	static constexpr int32 MaxActores = 50;
	static constexpr float CadaCuanto = 0.25f;

	static FNomosPaso& Get();

	void Begin(const FString& RunId, const FString& Texto);
	void End();
	bool Abierto() const { return bAbierto; }

	/** Vuelca lo recogido en un lote (50 actores como mucho y `mas` con el resto) y lo envía. */
	void Recoger();

	/** Por defecto, `POST /vivo/toque`; las pruebas lo cambian para quedarse con los lotes. */
	TFunction<void(const TSharedRef<FJsonObject>& Lote)> Enviar;

private:
	FNomosPaso();
	void Anotar(UObject* Objeto);
	void Foto(UWorld* Mundo, bool bComparar);
	bool Tick(float);
	static UWorld* Mundo();
	static bool Entrada(UObject* Objeto, FNomosActorTocado& Out);

	bool bAbierto = false;
	FString Run;
	FString Frase;
	int32 Transaccion = INDEX_NONE;
	TSet<TWeakObjectPtr<UObject>> Tocados;
	TMap<FString, FNomosActorTocado> Borrados;
	TMap<TWeakObjectPtr<AActor>, FTransform> Transformaciones;
	TArray<FDelegateHandle> Ganchos;
	FTSTicker::FDelegateHandle Temporizador;
};
