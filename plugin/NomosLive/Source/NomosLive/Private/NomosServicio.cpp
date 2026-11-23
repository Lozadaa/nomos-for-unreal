#include "NomosServicio.h"

#include "HttpModule.h"
#include "Interfaces/IHttpRequest.h"
#include "Interfaces/IHttpResponse.h"
#include "HAL/PlatformProcess.h"
#include "Misc/App.h"
#include "Misc/CommandLine.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Misc/Parse.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

DEFINE_LOG_CATEGORY(LogNomos);

#define LOCTEXT_NAMESPACE "NomosLive"

namespace
{
	// reintentos con el servicio caído: 2, 5 y 15 s, y luego cada 15 s
	constexpr float Esperas[] = {2.f, 5.f, 15.f};
	constexpr double PlazoArranque = 60.0;
}

FNomosServicio::FNomosServicio(const FString& InProyecto)
	: Dir(FPaths::ConvertRelativePathToFull(InProyecto))
{
	EstadoActual = FPaths::DirectoryExists(FPaths::Combine(Dir, TEXT("Tools"), TEXT("Nomos"))) ? ENomosEstado::Parado : ENomosEstado::SinNomos;
}

FNomosServicio::~FNomosServicio()
{
	FTSTicker::GetCoreTicker().RemoveTicker(Reintento);
	FTSTicker::GetCoreTicker().RemoveTicker(Arranque);
}

bool FNomosServicio::EsEditorDePersona()
{
	const TCHAR* Linea = FCommandLine::Get();
	return !(FApp::IsUnattended() || FParse::Param(Linea, TEXT("unattended")) || FParse::Param(Linea, TEXT("RenderOffscreen"))
		|| FParse::Param(Linea, TEXT("NullRHI")) || IsRunningCommandlet());
}

FText FNomosServicio::Frase() const
{
	switch (EstadoActual)
	{
	case ENomosEstado::SinNomos: return LOCTEXT("SinNomos", "Este proyecto no tiene Nomos.");
	case ENomosEstado::Arrancando: return LOCTEXT("Arrancando", "Arrancando…");
	case ENomosEstado::Listo: return LOCTEXT("Listo", "Listo");
	default: return Aviso.IsEmpty() ? LOCTEXT("Parado", "Nomos está parado") : Aviso;
	}
}

bool FNomosServicio::LeerServiceJson()
{
	// el puerto y el token cambian al reiniciar el servicio: se releen en cada intento
	FString Texto;
	Puerto = 0;
	if (!FFileHelper::LoadFileToString(Texto, *FPaths::Combine(Dir, TEXT(".nomos"), TEXT("service.json"))))
	{
		// un worker en su worktree: `.git` es un archivo «gitdir: <copia principal>/.git/worktrees/<nombre>» y el
		// servicio es el de la copia principal
		FString Git;
		if (!FFileHelper::LoadFileToString(Git, *FPaths::Combine(Dir, TEXT(".git"))) || !Git.StartsWith(TEXT("gitdir:")))
		{
			return false;
		}
		FString Principal = Git.Mid(7).TrimStartAndEnd().Replace(TEXT("\\"), TEXT("/"));
		const int32 Corte = Principal.Find(TEXT("/.git/worktrees/"));
		if (Corte == INDEX_NONE || !FFileHelper::LoadFileToString(Texto, *FPaths::Combine(Principal.Left(Corte), TEXT(".nomos"), TEXT("service.json"))))
		{
			return false;
		}
	}
	TSharedPtr<FJsonObject> Info;
	if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Texto), Info) || !Info.IsValid())
	{
		return false;
	}
	int32 Leido = 0;
	if (!Info->TryGetNumberField(TEXT("port"), Leido) || !Info->TryGetStringField(TEXT("token"), Token))
	{
		return false;
	}
	Puerto = Leido;
	return Puerto > 0;
}

void FNomosServicio::Poner(ENomosEstado Nuevo, const FText& NuevoAviso)
{
	Aviso = NuevoAviso;
	if (Nuevo == EstadoActual)
	{
		return;
	}
	EstadoActual = Nuevo;
	UE_LOG(LogNomos, Log, TEXT("Nomos: %s"), *Frase().ToString());
	AlCambiarEstado.Broadcast();
}

void FNomosServicio::Comprobar()
{
	if (EstadoActual == ENomosEstado::SinNomos || EstadoActual == ENomosEstado::Arrancando || bComprobando)
	{
		return;
	}
	if (!LeerServiceJson())
	{
		Caido();
		return;
	}
	bComprobando = true;
	TWeakPtr<FNomosServicio> Yo = AsShared();
	Pedir(TEXT("GET"), TEXT("/health"), FString(), [Yo](bool bOk, TSharedPtr<FJsonValue>)
	{
		if (TSharedPtr<FNomosServicio> S = Yo.Pin())
		{
			S->bComprobando = false;
			if (bOk)
			{
				S->Reintentos = 0;
				FTSTicker::GetCoreTicker().RemoveTicker(S->Reintento);
				S->Reintento.Reset();
				S->Poner(ENomosEstado::Listo);
			}
			else
			{
				S->Caido();
			}
		}
	}, 2.f, false);
}

void FNomosServicio::Caido()
{
	if (EstadoActual == ENomosEstado::SinNomos || EstadoActual == ENomosEstado::Arrancando)
	{
		return;
	}
	Poner(ENomosEstado::Parado, EstadoActual == ENomosEstado::Parado ? Aviso : FText::GetEmpty());
	ProgramarReintento();
}

void FNomosServicio::ProgramarReintento()
{
	if (Reintento.IsValid())
	{
		return;
	}
	const float Espera = Esperas[FMath::Min(Reintentos, static_cast<int32>(UE_ARRAY_COUNT(Esperas)) - 1)];
	++Reintentos;
	UE_LOG(LogNomos, Verbose, TEXT("Nomos: reintento en %.0f s"), Espera);
	TWeakPtr<FNomosServicio> Yo = AsShared();
	Reintento = FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([Yo](float)
	{
		if (TSharedPtr<FNomosServicio> S = Yo.Pin())
		{
			S->Reintento.Reset();
			S->Comprobar();
		}
		return false;
	}), Espera);
}

void FNomosServicio::Iniciar()
{
	if (EstadoActual != ENomosEstado::Parado)
	{
		return;
	}
#if PLATFORM_WINDOWS
	const FString Envoltorio = FPaths::Combine(Dir, TEXT("nomos.cmd"));
	const FString Programa = TEXT("cmd.exe");
	const FString Argumentos = FString::Printf(TEXT("/c \"\"%s\" start --data .nomos --no-open\""), *FPaths::ConvertRelativePathToFull(Envoltorio).Replace(TEXT("/"), TEXT("\\")));
#else
	const FString Envoltorio = FPaths::Combine(Dir, TEXT("nomos.sh"));
	const FString Programa = TEXT("/bin/sh");
	const FString Argumentos = FString::Printf(TEXT("\"%s\" start --data .nomos --no-open"), *Envoltorio);
#endif
	if (!FPaths::FileExists(Envoltorio))
	{
		Poner(ENomosEstado::Parado, LOCTEXT("SinEnvoltorio", "Falta nomos.cmd en la raíz del juego."));
		return;
	}
	FProcHandle Proceso = FPlatformProcess::CreateProc(*Programa, *Argumentos, true, true, true, nullptr, 0, *Dir, nullptr);
	if (!Proceso.IsValid())
	{
		Poner(ENomosEstado::Parado, LOCTEXT("NoLanzo", "Nomos no arrancó: mira `nomos doctor`"));
		return;
	}
	FPlatformProcess::CloseProc(Proceso);
	FTSTicker::GetCoreTicker().RemoveTicker(Reintento);
	Reintento.Reset();
	Poner(ENomosEstado::Arrancando);
	ArranqueHasta = FPlatformTime::Seconds() + PlazoArranque;
	Arranque = FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateSP(this, &FNomosServicio::TickArranque), 1.f);
}

bool FNomosServicio::TickArranque(float)
{
	if (FPlatformTime::Seconds() > ArranqueHasta)
	{
		Arranque.Reset();
		Reintentos = static_cast<int32>(UE_ARRAY_COUNT(Esperas));
		Poner(ENomosEstado::Parado, LOCTEXT("NoArranco", "Nomos no arrancó: mira `nomos doctor`"));
		ProgramarReintento();
		return false;
	}
	if (bComprobando || !LeerServiceJson())
	{
		return true;
	}
	bComprobando = true;
	TWeakPtr<FNomosServicio> Yo = AsShared();
	Pedir(TEXT("GET"), TEXT("/health"), FString(), [Yo](bool bOk, TSharedPtr<FJsonValue>)
	{
		TSharedPtr<FNomosServicio> S = Yo.Pin();
		if (!S.IsValid())
		{
			return;
		}
		S->bComprobando = false;
		if (bOk && S->EstadoActual == ENomosEstado::Arrancando)
		{
			FTSTicker::GetCoreTicker().RemoveTicker(S->Arranque);
			S->Arranque.Reset();
			S->Reintentos = 0;
			S->Poner(ENomosEstado::Listo);
		}
	}, 1.f, false);
	return true;
}

void FNomosServicio::Get(const FString& Ruta, FNomosRespuesta AlTerminar, float Plazo)
{
	Pedir(TEXT("GET"), Ruta, FString(), MoveTemp(AlTerminar), Plazo, true);
}

void FNomosServicio::Post(const FString& Ruta, const TSharedRef<FJsonObject>& Cuerpo, FNomosRespuesta AlTerminar, float Plazo)
{
	FString Texto;
	FJsonSerializer::Serialize(Cuerpo, TJsonWriterFactory<>::Create(&Texto));
	Pedir(TEXT("POST"), Ruta, Texto, MoveTemp(AlTerminar), Plazo, true);
}

void FNomosServicio::Pedir(const FString& Verbo, const FString& Ruta, const FString& Cuerpo, FNomosRespuesta AlTerminar, float Plazo, bool bAvisarCaida)
{
	if (EstadoActual == ENomosEstado::SinNomos || (Puerto <= 0 && !LeerServiceJson()))
	{
		if (AlTerminar)
		{
			AlTerminar(false, nullptr);
		}
		return;
	}
	TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Peticion = FHttpModule::Get().CreateRequest();
	Peticion->SetURL(FString::Printf(TEXT("http://127.0.0.1:%d%s"), Puerto, *Ruta));
	Peticion->SetVerb(Verbo);
	Peticion->SetHeader(TEXT("Authorization"), TEXT("Bearer ") + Token);
	Peticion->SetHeader(TEXT("Accept"), TEXT("application/json"));
	if (Verbo == TEXT("POST"))
	{
		Peticion->SetHeader(TEXT("Content-Type"), TEXT("application/json"));
		Peticion->SetContentAsString(Cuerpo);
	}
	Peticion->SetTimeout(Plazo);
	TWeakPtr<FNomosServicio> Yo = AsShared();
	Peticion->OnProcessRequestComplete().BindLambda([Yo, AlTerminar = MoveTemp(AlTerminar), bAvisarCaida](FHttpRequestPtr, FHttpResponsePtr Respuesta, bool bConectado)
	{
		TSharedPtr<FNomosServicio> S = Yo.Pin();
		const int32 Codigo = Respuesta.IsValid() ? Respuesta->GetResponseCode() : 0;
		TSharedPtr<FJsonValue> Datos;
		bool bOk = bConectado && Codigo >= 200 && Codigo < 300;
		if (bOk)
		{
			bOk = FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Respuesta->GetContentAsString()), Datos) && Datos.IsValid();
		}
		if (S.IsValid() && bAvisarCaida)
		{
			if (!bConectado || Codigo == 0)
			{
				S->Caido();
			}
			else if (Codigo == 401)
			{
				S->LeerServiceJson();
			}
		}
		if (AlTerminar)
		{
			AlTerminar(bOk, Datos);
		}
	});
	Peticion->ProcessRequest();
}

#undef LOCTEXT_NAMESPACE
