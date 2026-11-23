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
