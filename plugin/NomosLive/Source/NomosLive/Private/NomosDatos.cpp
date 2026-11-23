#include "NomosDatos.h"

#include "Dom/JsonObject.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

#define LOCTEXT_NAMESPACE "NomosLive"

namespace NomosDatos
{
	TSharedPtr<FJsonValue> Parsear(const FString& Texto)
	{
		TSharedPtr<FJsonValue> Valor;
		if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Texto), Valor))
		{
			return nullptr;
		}
		return Valor;
	}

	TSharedPtr<FJsonObject> Objeto(const TSharedPtr<FJsonValue>& Valor)
	{
		return Valor.IsValid() && Valor->Type == EJson::Object ? Valor->AsObject() : nullptr;
	}

	static const TArray<TSharedPtr<FJsonValue>>* Lista(const TSharedPtr<FJsonValue>& Valor)
	{
		return Valor.IsValid() && Valor->Type == EJson::Array ? &Valor->AsArray() : nullptr;
	}

	FString Cadena(const TSharedPtr<FJsonObject>& Obj, const TCHAR* Campo)
	{
		FString Texto;
		if (Obj.IsValid())
		{
			Obj->TryGetStringField(Campo, Texto);
		}
		return Texto;
	}

	TArray<FString> Cadenas(const TSharedPtr<FJsonObject>& Obj, const TCHAR* Campo)
	{
		TArray<FString> Out;
		const TArray<TSharedPtr<FJsonValue>>* Valores = nullptr;
		if (Obj.IsValid() && Obj->TryGetArrayField(Campo, Valores))
		{
			for (const TSharedPtr<FJsonValue>& V : *Valores)
			{
				FString S;
				if (V.IsValid() && V->TryGetString(S))
				{
					Out.Add(S);
				}
			}
		}
		return Out;
	}

	bool LeerMensajes(const TSharedPtr<FJsonValue>& Valor, TArray<FNomosMensaje>& Out)
	{
		Out.Reset();
		const TArray<TSharedPtr<FJsonValue>>* Items = Lista(Valor);
		if (!Items)
		{
			return false;
		}
		for (const TSharedPtr<FJsonValue>& Item : *Items)
		{
			TSharedPtr<FJsonObject> O = Objeto(Item);
			if (!O.IsValid() || !O->HasTypedField<EJson::String>(TEXT("id")))
			{
				return false;
			}
			FNomosMensaje& M = Out.AddDefaulted_GetRef();
			M.Id = Cadena(O, TEXT("id"));
			M.Texto = Cadena(O, TEXT("text"));
			M.Estado = Cadena(O, TEXT("state"));
			M.De = Cadena(O, TEXT("from"));
			M.Creado = Cadena(O, TEXT("createdAt"));
			const TArray<TSharedPtr<FJsonValue>>* Respuestas = nullptr;
			if (O->TryGetArrayField(TEXT("replies"), Respuestas))
			{
				for (const TSharedPtr<FJsonValue>& R : *Respuestas)
				{
					M.Respuestas.Add(Cadena(Objeto(R), TEXT("text")));
				}
			}
			const TArray<TSharedPtr<FJsonValue>>* Enlaces = nullptr;
			if (O->TryGetArrayField(TEXT("links"), Enlaces))
			{
				for (const TSharedPtr<FJsonValue>& E : *Enlaces)
				{
					TSharedPtr<FJsonObject> EO = Objeto(E);
					M.Enlaces.Add({Cadena(EO, TEXT("kind")), Cadena(EO, TEXT("taskId"))});
				}
			}
		}
		return true;
	}

	static bool LeerTareaObjeto(const TSharedPtr<FJsonObject>& O, FNomosTarea& T)
	{
		if (!O.IsValid() || !O->HasTypedField<EJson::String>(TEXT("id")) || !O->HasTypedField<EJson::String>(TEXT("state")))
		{
			return false;
		}
		T.Id = Cadena(O, TEXT("id"));
		T.Titulo = Cadena(O, TEXT("title"));
		T.Estado = Cadena(O, TEXT("state"));
		T.Ahora = Cadena(O, TEXT("ahora"));
		T.Spec = Cadena(O, TEXT("spec"));
		T.Creada = Cadena(O, TEXT("createdAt"));
		T.Criterios = Cadenas(O, TEXT("acceptance"));
		double Prioridad = 0;
		O->TryGetNumberField(TEXT("priority"), Prioridad);
		T.Prioridad = static_cast<int32>(Prioridad);
		return true;
	}

	bool LeerTareas(const TSharedPtr<FJsonValue>& Valor, TArray<FNomosTarea>& Out)
	{
		Out.Reset();
		const TArray<TSharedPtr<FJsonValue>>* Items = Lista(Valor);
		if (!Items)
		{
			return false;
		}
		for (const TSharedPtr<FJsonValue>& Item : *Items)
		{
			if (!LeerTareaObjeto(Objeto(Item), Out.AddDefaulted_GetRef()))
			{
				Out.Reset();
				return false;
			}
		}
		Out.StableSort([](const FNomosTarea& A, const FNomosTarea& B)
		{
			if (A.Abierta() != B.Abierta())
			{
				return A.Abierta();
			}
			if (A.Prioridad != B.Prioridad)
			{
				return A.Prioridad > B.Prioridad;
			}
			return A.Creada < B.Creada;
		});
		return true;
	}

	bool LeerTarea(const TSharedPtr<FJsonValue>& Valor, FNomosTarea& Out)
	{
		TSharedPtr<FJsonObject> O = Objeto(Valor);
		const TSharedPtr<FJsonObject>* Tarea = nullptr;
		return O.IsValid() && O->TryGetObjectField(TEXT("task"), Tarea) && LeerTareaObjeto(*Tarea, Out);
	}

	bool LeerDecisiones(const TSharedPtr<FJsonValue>& Valor, TArray<FNomosDecision>& Out)
	{
		Out.Reset();
		const TArray<TSharedPtr<FJsonValue>>* Items = Lista(Valor);
		if (!Items)
		{
			return false;
		}
		for (const TSharedPtr<FJsonValue>& Item : *Items)
		{
			TSharedPtr<FJsonObject> O = Objeto(Item);
			const TArray<TSharedPtr<FJsonValue>>* Opciones = nullptr;
			if (!O.IsValid() || !O->TryGetArrayField(TEXT("options"), Opciones))
			{
				Out.Reset();
				return false;
			}
			if (Cadena(O, TEXT("state")) != TEXT("open") && O->HasField(TEXT("state")))
			{
				continue;
			}
			FNomosDecision& D = Out.AddDefaulted_GetRef();
			D.Id = Cadena(O, TEXT("id"));
			D.TareaId = Cadena(O, TEXT("taskId"));
			D.Motivo = Cadena(O, TEXT("reason"));
			for (const TSharedPtr<FJsonValue>& V : *Opciones)
			{
				TSharedPtr<FJsonObject> OO = Objeto(V);
				FNomosOpcion& Op = D.Opciones.AddDefaulted_GetRef();
				Op.Id = Cadena(OO, TEXT("id"));
				Op.Etiqueta = Cadena(OO, TEXT("label"));
				Op.Descripcion = Cadena(OO, TEXT("description"));
				bool bRecomendada = false;
				if (OO.IsValid() && OO->TryGetBoolField(TEXT("recommended"), bRecomendada))
				{
					Op.bRecomendada = bRecomendada;
				}
			}
		}
		return true;
	}

	bool LeerAprobaciones(const TSharedPtr<FJsonValue>& Valor, TArray<FNomosAprobacion>& Out)
	{
		Out.Reset();
		TSharedPtr<FJsonObject> O = Objeto(Valor);
		const TArray<TSharedPtr<FJsonValue>>* Items = nullptr;
		if (!O.IsValid() || !O->TryGetArrayField(TEXT("items"), Items))
		{
			return false;
		}
		for (const TSharedPtr<FJsonValue>& Item : *Items)
		{
			TSharedPtr<FJsonObject> A = Objeto(Item);
			if (!A.IsValid() || Cadena(A, TEXT("state")) != TEXT("pending"))
			{
				continue;
			}
			FNomosAprobacion& Ap = Out.AddDefaulted_GetRef();
			Ap.Id = Cadena(A, TEXT("id"));
			Ap.TareaId = Cadena(A, TEXT("taskId"));
			Ap.Titulo = Cadena(A, TEXT("title"));
			Ap.Resumen = Cadena(A, TEXT("summary"));
			Ap.Foco = Cadenas(A, TEXT("focus"));
		}
		return true;
	}

	static FVector Vector(const TSharedPtr<FJsonObject>& O, const TCHAR* Campo)
	{
		const TArray<TSharedPtr<FJsonValue>>* V = nullptr;
		if (!O.IsValid() || !O->TryGetArrayField(Campo, V) || V->Num() != 3)
		{
			return FVector::ZeroVector;
		}
		return FVector((*V)[0]->AsNumber(), (*V)[1]->AsNumber(), (*V)[2]->AsNumber());
	}

	bool LeerAgentes(const TSharedPtr<FJsonValue>& Valor, TArray<FNomosAgente>& Out)
	{
		Out.Reset();
		const TArray<TSharedPtr<FJsonValue>>* Items = Lista(Valor);
		if (!Items)
		{
			return false;
		}
		for (const TSharedPtr<FJsonValue>& Item : *Items)
		{
			TSharedPtr<FJsonObject> O = Objeto(Item);
			if (!O.IsValid() || !O->HasTypedField<EJson::String>(TEXT("runId")))
			{
				Out.Reset();
				return false;
			}
			FNomosAgente& A = Out.AddDefaulted_GetRef();
			A.RunId = Cadena(O, TEXT("runId"));
			A.Nombre = Cadena(O, TEXT("nombre"));
			A.Rol = Cadena(O, TEXT("rol"));
			A.TareaId = Cadena(O, TEXT("taskId"));
			A.Titulo = Cadena(O, TEXT("titulo"));
			A.Ahora = Cadena(O, TEXT("ahora"));
			A.Desde = Fecha(Cadena(O, TEXT("desde")));
			A.Archivos = Cadenas(O, TEXT("archivos"));
			const FString Color = Cadena(O, TEXT("color"));
			if (!Color.IsEmpty())
			{
				A.Color = FLinearColor(FColor::FromHex(Color));
			}
		}
		return true;
	}

	bool LeerToques(const TSharedPtr<FJsonValue>& Valor, int64& N, TArray<FNomosToque>& Out)
	{
		Out.Reset();
		TSharedPtr<FJsonObject> O = Objeto(Valor);
		const TArray<TSharedPtr<FJsonValue>>* Items = nullptr;
		if (!O.IsValid() || !O->TryGetNumberField(TEXT("n"), N) || !O->TryGetArrayField(TEXT("toques"), Items))
		{
			return false;
		}
		for (const TSharedPtr<FJsonValue>& Item : *Items)
		{
			TSharedPtr<FJsonObject> T = Objeto(Item);
			if (!T.IsValid())
			{
				continue;
			}
			FNomosToque& Toque = Out.AddDefaulted_GetRef();
			T->TryGetNumberField(TEXT("n"), Toque.N);
			T->TryGetNumberField(TEXT("mas"), Toque.Mas);
			Toque.RunId = Cadena(T, TEXT("runId"));
			Toque.Nivel = Cadena(T, TEXT("nivel"));
			Toque.Texto = Cadena(T, TEXT("texto"));
			const TArray<TSharedPtr<FJsonValue>>* Actores = nullptr;
			if (T->TryGetArrayField(TEXT("actores"), Actores))
			{
				for (const TSharedPtr<FJsonValue>& V : *Actores)
				{
					TSharedPtr<FJsonObject> A = Objeto(V);
					FNomosActorTocado& Actor = Toque.Actores.AddDefaulted_GetRef();
					Actor.Ruta = Cadena(A, TEXT("ruta"));
					Actor.Etiqueta = Cadena(A, TEXT("etiqueta"));
					Actor.Centro = Vector(A, TEXT("centro"));
					Actor.Extension = Vector(A, TEXT("extension"));
				}
			}
		}
		return true;
	}

	FString Lista(const TArray<FString>& Cosas, int32 Max, int32 Extra)
	{
		TArray<FString> Primeras(Cosas.GetData(), FMath::Min(Cosas.Num(), Max));
		FString Texto = FString::Join(Primeras, TEXT(", "));
		const int32 Resto = Cosas.Num() - Primeras.Num() + Extra;
		if (Resto > 0)
		{
			Texto += FString::Printf(TEXT(" y %d más"), Resto);
		}
		return Texto;
	}

	static TArray<FNomosHaciendo> LeerHaciendo(const TSharedPtr<FJsonObject>& O)
	{
		TArray<FNomosHaciendo> Out;
		const TArray<TSharedPtr<FJsonValue>>* Items = nullptr;
		if (O.IsValid() && O->TryGetArrayField(TEXT("haciendo"), Items))
		{
			for (const TSharedPtr<FJsonValue>& V : *Items)
			{
				TSharedPtr<FJsonObject> H = Objeto(V);
				Out.Add({Cadena(H, TEXT("taskId")), Cadena(H, TEXT("titulo")), Cadena(H, TEXT("ahora"))});
			}
		}
		return Out;
	}

	static TArray<FString> Rutas(const TArray<TSharedPtr<FJsonValue>>* Items)
	{
		TArray<FString> Out;
		if (Items)
		{
			for (const TSharedPtr<FJsonValue>& V : *Items)
			{
				const FString Ruta = Cadena(Objeto(V), TEXT("path"));
				if (!Ruta.IsEmpty())
				{
					Out.AddUnique(Ruta);
				}
			}
		}
		return Out;
	}

	bool LeerEquipo(const TSharedPtr<FJsonValue>& Valor, const TSharedPtr<FJsonValue>& MisReservas, const FDateTime& Ahora, FNomosEquipo& Out)
	{
		Out = FNomosEquipo();
		TSharedPtr<FJsonObject> O = Objeto(Valor);
		if (!O.IsValid() || !O->HasField(TEXT("peers")))
		{
			return false;
		}
		const TSharedPtr<FJsonObject>* Yo = nullptr;
		if (!O->TryGetObjectField(TEXT("me"), Yo))
		{
			return true; // `me: null`: el equipo está apagado
		}
		Out.bEncendido = true;
		const TArray<FString> Mias = Rutas(Lista(MisReservas));

		FNomosPersona& Mi = Out.Personas.AddDefaulted_GetRef();
		Mi.bYo = true;
		Mi.Id = Cadena(*Yo, TEXT("id"));
		Mi.Nombre = Cadena(*Yo, TEXT("name"));
		Mi.Frente = Cadena(*Yo, TEXT("frente"));
		Mi.Estado = Cadena(*Yo, TEXT("estado"));
		Mi.Latido = Ahora;
		Mi.Haciendo = LeerHaciendo(*Yo);
		Mi.Reservas = Mias;

		const TArray<TSharedPtr<FJsonValue>>* Peers = nullptr;
		O->TryGetArrayField(TEXT("peers"), Peers);
		for (const TSharedPtr<FJsonValue>& V : Peers ? *Peers : TArray<TSharedPtr<FJsonValue>>())
		{
			TSharedPtr<FJsonObject> P = Objeto(V);
			if (!P.IsValid())
			{
				continue;
			}
			FNomosPersona& Otro = Out.Personas.AddDefaulted_GetRef();
			Otro.Id = Cadena(P, TEXT("id"));
			Otro.Nombre = Cadena(P, TEXT("name"));
			Otro.Frente = Cadena(P, TEXT("frente"));
			Otro.Estado = Cadena(P, TEXT("estado"));
			const FString Latido = Cadena(P, TEXT("latido"));
			Otro.Latido = Fecha(Latido.IsEmpty() ? Cadena(P, TEXT("updatedAt")) : Latido);
			Otro.Haciendo = LeerHaciendo(P);
			const TArray<TSharedPtr<FJsonValue>>* Reservas = nullptr;
			P->TryGetArrayField(TEXT("leases"), Reservas);
			Otro.Reservas = Rutas(Reservas);
			for (const FString& Ruta : Otro.Reservas)
			{
				if (Mias.Contains(Ruta))
				{
					Otro.Choques.Add(Ruta);
				}
			}
			const TSharedPtr<FJsonObject>* Build = nullptr;
			if (P->TryGetObjectField(TEXT("build"), Build))
			{
				Otro.Build = Cadena(*Build, TEXT("commit")).Left(7);
				Otro.BuildEn = Fecha(Cadena(*Build, TEXT("at")));
			}
		}
		auto Rango = [](const FString& Estado) { return Estado == TEXT("trabajando") ? 0 : Estado == TEXT("conectado") ? 1 : 2; };
		Out.Personas.StableSort([&Rango](const FNomosPersona& A, const FNomosPersona& B)
		{
			if (A.bYo != B.bYo)
			{
				return A.bYo;
			}
			if (Rango(A.Estado) != Rango(B.Estado))
			{
				return Rango(A.Estado) < Rango(B.Estado);
			}
			return A.Nombre < B.Nombre;
		});
		for (const FNomosPersona& P : Out.Personas)
		{
			Out.Conectados += P.Estado != TEXT("ausente") ? 1 : 0;
		}
		return true;
	}

	FText LineaHaciendo(const FNomosPersona& Persona)
	{
		if (Persona.Haciendo.IsEmpty())
		{
			return LOCTEXT("SinNada", "Sin nada en marcha");
		}
		const FNomosHaciendo& Primera = Persona.Haciendo[0];
		FText Linea = Primera.Ahora.IsEmpty() ? FText::FromString(Primera.Titulo)
			: FText::Format(LOCTEXT("TituloAhora", "{0} · {1}"), FText::FromString(Primera.Titulo), FText::FromString(Primera.Ahora));
		if (Persona.Haciendo.Num() > 1)
		{
			Linea = FText::Format(LOCTEXT("YMas", "{0} y {1} más"), Linea, FText::AsNumber(Persona.Haciendo.Num() - 1));
		}
		return Linea;
	}

	FText PalabraDeTarea(const FString& Estado)
	{
		if (Estado == TEXT("pendiente")) return LOCTEXT("TPendiente", "Pendiente");
		if (Estado == TEXT("preparada")) return LOCTEXT("TPreparada", "Lista");
		if (Estado == TEXT("implementando")) return LOCTEXT("TImplementando", "Haciendo");
		if (Estado == TEXT("revisando")) return LOCTEXT("TRevisando", "Revisión");
		if (Estado == TEXT("probando")) return LOCTEXT("TProbando", "Pruebas");
		if (Estado == TEXT("integrando")) return LOCTEXT("TIntegrando", "Integrando");
		if (Estado == TEXT("cerrando")) return LOCTEXT("TCerrando", "Cerrando");
		if (Estado == TEXT("done")) return LOCTEXT("TDone", "Hecha");
		return FText::FromString(Estado);
	}

	FText PalabraDeMensaje(const FString& Estado)
	{
		if (Estado == TEXT("recibido")) return LOCTEXT("MRecibido", "Recibido");
		if (Estado == TEXT("leido")) return LOCTEXT("MLeido", "Leído");
		if (Estado == TEXT("respondiendo")) return LOCTEXT("MRespondiendo", "Respondiendo…");
		if (Estado == TEXT("respondido")) return LOCTEXT("MRespondido", "Respondido");
		return FText::FromString(Estado);
	}

	FDateTime Fecha(const FString& Iso)
	{
		FDateTime Out;
		return FDateTime::ParseIso8601(*Iso, Out) ? Out : FDateTime();
	}

	FText HaceCuanto(const FDateTime& Desde, const FDateTime& Ahora)
	{
		const double Minutos = (Ahora - Desde).GetTotalMinutes();
		if (Minutos < 1)
		{
			return LOCTEXT("Ahora", "ahora");
		}
		if (Minutos < 60)
		{
			return FText::Format(LOCTEXT("HaceMin", "hace {0} min"), FText::AsNumber(FMath::FloorToInt(Minutos)));
		}
		if (Minutos < 48 * 60)
		{
			return FText::Format(LOCTEXT("HaceH", "hace {0} h"), FText::AsNumber(FMath::FloorToInt(Minutos / 60)));
		}
		return FText::Format(LOCTEXT("HaceD", "hace {0} d"), FText::AsNumber(FMath::FloorToInt(Minutos / (60 * 24))));
	}

	FText Duracion(const FTimespan& Tiempo)
	{
		const int32 Minutos = FMath::Max(0, FMath::FloorToInt(Tiempo.GetTotalMinutes()));
		if (Minutos < 60)
		{
			return FText::Format(LOCTEXT("DurMin", "{0} min"), FText::AsNumber(Minutos));
		}
		return FText::Format(LOCTEXT("DurH", "{0} h {1} min"), FText::AsNumber(Minutos / 60), FText::AsNumber(Minutos % 60));
	}
}

#undef LOCTEXT_NAMESPACE
