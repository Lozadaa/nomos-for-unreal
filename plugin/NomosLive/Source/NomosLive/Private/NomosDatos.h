#pragma once

#include "CoreMinimal.h"
#include "Dom/JsonValue.h"

/** Lo que la ventana lee del servicio, ya convertido. Leer* devuelve falso si el JSON no tiene la forma esperada. */

struct FNomosEnlace
{
	FString Tipo;     // task, decision, correction
	FString TareaId;
};

struct FNomosMensaje
{
	FString Id;
	FString Texto;
	FString Estado;   // recibido, leido, respondiendo, respondido
	FString De;       // vacío: tú
	FString Creado;
	TArray<FString> Respuestas;
	TArray<FNomosEnlace> Enlaces;
};

struct FNomosTarea
{
	FString Id;
	FString Titulo;
	FString Estado;
	FString Ahora;
	FString Spec;
	FString Creada;
	TArray<FString> Criterios;
	int32 Prioridad = 0;
	bool Abierta() const { return Estado != TEXT("done"); }
};

struct FNomosOpcion
{
	FString Id;
	FString Etiqueta;
	FString Descripcion;
	bool bRecomendada = false;
};

struct FNomosDecision
{
	FString Id;
	FString TareaId;
	FString Motivo;
	TArray<FNomosOpcion> Opciones;
};

struct FNomosAprobacion
{
	FString Id;
	FString TareaId;
	FString Titulo;
	FString Resumen;
	TArray<FString> Foco;
};

/** Un actor (o un asset, con la caja a cero) que tocó un agente, como viaja en un toque. */
struct FNomosActorTocado
{
	FString Ruta;
	FString Etiqueta;
	FVector Centro = FVector::ZeroVector;
	FVector Extension = FVector::ZeroVector;
};

struct FNomosToque
{
	int64 N = 0;
	FString RunId;
	FString Nivel;
	FString Texto;
	TArray<FNomosActorTocado> Actores;
	int32 Mas = 0;
};

/** Un agente en marcha (`GET /vivo/agentes`). */
struct FNomosAgente
{
	FString RunId;
	FString Nombre;
	FString Rol;
	FString TareaId;
	FString Titulo;
	FString Ahora;
	FLinearColor Color = FLinearColor::Gray;
	FDateTime Desde;
	TArray<FString> Archivos;
};

namespace NomosDatos
{
	/** nullptr si no es JSON. */
	TSharedPtr<FJsonValue> Parsear(const FString& Texto);

	bool LeerMensajes(const TSharedPtr<FJsonValue>& Valor, TArray<FNomosMensaje>& Out);
	/** Abiertas antes que hechas; luego por prioridad (mayor primero) y por fecha de creación. */
	bool LeerTareas(const TSharedPtr<FJsonValue>& Valor, TArray<FNomosTarea>& Out);
	/** `GET /tasks/<id>`: {task: {...}}. */
	bool LeerTarea(const TSharedPtr<FJsonValue>& Valor, FNomosTarea& Out);
	bool LeerDecisiones(const TSharedPtr<FJsonValue>& Valor, TArray<FNomosDecision>& Out);
	/** Solo las pendientes de `GET /approvals` ({pending, items}). */
	bool LeerAprobaciones(const TSharedPtr<FJsonValue>& Valor, TArray<FNomosAprobacion>& Out);

	bool LeerAgentes(const TSharedPtr<FJsonValue>& Valor, TArray<FNomosAgente>& Out);
	/** `GET /vivo/toques`: {n, toques}. */
	bool LeerToques(const TSharedPtr<FJsonValue>& Valor, int64& N, TArray<FNomosToque>& Out);
	/** «a, b, c y 3 más» con los Max primeros. */
	FString Lista(const TArray<FString>& Cosas, int32 Max, int32 Extra = 0);

	/** El estado de una tarea en una palabra. */
	FText PalabraDeTarea(const FString& Estado);
	FText PalabraDeMensaje(const FString& Estado);
	/** «ahora», «hace 4 min», «hace 2 h», «hace 3 d». */
	FText HaceCuanto(const FDateTime& Desde, const FDateTime& Ahora);
	/** «12 min», «2 h 5 min». */
	FText Duracion(const FTimespan& Tiempo);
	FDateTime Fecha(const FString& Iso);

	TSharedPtr<FJsonObject> Objeto(const TSharedPtr<FJsonValue>& Valor);
	FString Cadena(const TSharedPtr<FJsonObject>& Objeto, const TCHAR* Campo);
	TArray<FString> Cadenas(const TSharedPtr<FJsonObject>& Objeto, const TCHAR* Campo);
}
