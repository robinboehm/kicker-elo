# Sistema ELO para Ligas de Fútbol de Mesa

Un sistema completo de clasificación ELO para ligas de fútbol de mesa (futbolín) que incluye una aplicación web y un scraper de datos.

## 📋 Descripción

Este proyecto consta de dos componentes principales:

1. **Aplicación Web ELO** (`app/`): Una aplicación web desarrollada en C++ usando el framework Wt que muestra clasificaciones ELO y estadísticas de jugadores
2. **Scraper de Datos** (`scraper/`): Una herramienta de línea de comandos que recopila datos de partidos desde sitios web de federaciones alemanas de fútbol de mesa (TFVB y DTFB)

## 🏗️ Arquitectura

### Aplicación Web
- **Framework**: Wt (C++ Web Toolkit)
- **Base de Datos**: SQLite
- **Interfaz**: Web responsive con CSS personalizado
- **Características**:
  - Visualización de clasificaciones ELO
  - Perfiles detallados de jugadores
  - Interfaz móvil optimizada
  - Sistema de navegación por menús

### Scraper de Datos
- **Framework**: Qt5 (Core, Network)
- **Parser HTML**: Gumbo Parser
- **Fuentes de Datos**:
  - TFVB (Federación Alemana de Fútbol de Mesa de Berlín)
  - DTFB (Federación Alemana de Fútbol de Mesa)

## 🛠️ Requisitos del Sistema

### Dependencias
- **C++ Compiler** con soporte para C++14
- **CMake** >= 3.1.0
- **Qt5** (Core, Sql, Network)
- **Wt** (Web Toolkit)
- **Gumbo Parser** (incluido en `3rdparty/`)
- **SQLite3**

### Bibliotecas del Sistema
- `libwt-dev`
- `libwthttp-dev` o `libwtfcgi-dev`
- `qtbase5-dev`
- `libsqlite3-dev`

## 🚀 Compilación

### Aplicación Web

```bash
cd app/
mkdir build && cd build
cmake ..
make
```

Para compilar con soporte FCGI:
```bash
cmake -DBUILD_FCGI=ON ..
make
```

### Scraper

```bash
cd scraper/
qmake scraper.pro
make
```

## ⚙️ Configuración

### Variables de Entorno para la Aplicación Web

- `LOGPATH`: Ruta del archivo de log (por defecto: `elo.log`)
- `SQLITEDB`: Ruta de la base de datos SQLite principal
- `ENV_DB_PATH_BERLIN`: Ruta de la base de datos de Berlín
- `ENV_DB_PATH_GERMANY`: Ruta de la base de datos de Alemania

### Configuración del Servidor Web

Para desplegar con lighttpd, agregar la siguiente configuración:

```
fastcgi.server = (
    "/tfvb-elo" => (
        "tfvb-elo" => (
            "socket" => "/var/run/wt/socket",
            "bin-path" => "/var/elo/eloapp.fcgi",
            "max-procs" => 4,
            "check-local" => "disable",
            "bin-environment" => (
                "LOGPATH" => "/var/elo/elo.log",
                "SQLITEDB" => "/var/elo/db.sqlite",
                "LD_LIBRARY_PATH" => "/usr/local/lib",
                "WT_APP_ROOT" => "/var/elo",
            )
        )
    )
)
```

**Nota**: Asegúrese de que el directorio `/var/run/wt` se cree al iniciar el sistema.

## 📊 Uso del Scraper

### Sintaxis Básica

```bash
./scraper [opciones] <ruta-base-datos-sqlite>
```

### Opciones Disponibles

- `--league-sources, -l <ruta>`: Archivos fuente para partidos de liga
- `--tournament-season, -t <temporada>`: Temporada para consultar torneos (1-15, por defecto: 15)
- `--tournament-source, -s <fuente>`: Sitio web para consultar torneos (`dtfb` o `tfvb`, por defecto: `tfvb`)
- `--kleague <k>`: Factor K para partidos de liga de 2 sets (por defecto: 18)
- `--ktournament <k>`: Factor K para partidos de torneo (por defecto: 24)
- `--recompute, -r`: Forzar recálculo del ELO

### Ejemplos de Uso

```bash
# Scraping básico de liga
./scraper -l tfvb-league.sources database.sqlite

# Scraping de torneos de temporada específica
./scraper -t 14 -s tfvb database.sqlite

# Recálculo forzado con factores K personalizados
./scraper --recompute --kleague 20 --ktournament 25 database.sqlite
```

## 📁 Estructura del Proyecto

```
.
├── app/                    # Aplicación web ELO
│   ├── main.cpp           # Punto de entrada
│   ├── app.cpp/hpp        # Clase principal de aplicación
│   ├── rankingwidget.*    # Widget de clasificaciones
│   ├── playerwidget.*     # Widget de perfil de jugador
│   ├── database.*         # Capa de acceso a datos
│   ├── docroot/           # Recursos web estáticos
│   └── CMakeLists.txt     # Configuración de compilación
├── scraper/               # Herramienta de scraping
│   ├── main.cpp          # Lógica principal del scraper
│   ├── downloader.*      # Cliente HTTP
│   ├── league.*          # Parser de datos de liga
│   ├── tournament.*      # Parser de datos de torneo
│   ├── database.*        # Interfaz de base de datos
│   └── scraper.pro       # Archivo de proyecto Qt
├── 3rdparty/             # Dependencias externas
│   └── gumbo-parser/     # Parser HTML
├── *.sources             # Archivos de configuración de fuentes
├── DEPLOY                # Instrucciones de despliegue
└── TODO                  # Lista de tareas pendientes
```

## 🎯 Funcionalidades

### Sistema ELO
- Cálculo automático de clasificaciones ELO
- Factores K configurables para diferentes tipos de competición
- Soporte para partidos de liga y torneo
- Diferenciación entre competiciones de 1 y 2 sets

### Aplicación Web
- Clasificaciones en tiempo real
- Perfiles detallados de jugadores con historial
- Interfaz responsive para móviles
- Sistema de navegación intuitivo

### Scraper de Datos
- Scraping automático desde múltiples fuentes
- Detección de duplicados
- Procesamiento incremental
- Logs detallados de actividad

## 🔧 Desarrollo

### Archivos de Configuración de Fuentes

Los archivos `.sources` contienen URLs de las páginas a scrapear:

- `tfvb-league.sources`: URLs de ligas TFVB
- `dtfb-league.sources`: URLs de ligas DTFB
- `cup.sources`: URLs de copas/torneos

Formato: Una URL por línea, las líneas que comienzan con `#` son comentarios.

### Base de Datos

El sistema utiliza SQLite con las siguientes tablas principales:
- Jugadores y sus datos ELO
- Partidos con resultados detallados
- Competiciones (ligas y torneos)
- Histórico de cambios ELO

## 📝 Tareas Pendientes

- Mostrar solo jugadores activos (con checkbox opcional)
- Menor valor para mini-challengers
- Optimizaciones de rendimiento
- Mejoras en la interfaz de usuario

## 📄 Licencia

Este proyecto es de código abierto. Consulte los archivos de licencia individuales para más detalles.

## 🤝 Contribuciones

Las contribuciones son bienvenidas. Por favor:

1. Fork el repositorio
2. Cree una rama para su funcionalidad
3. Realice commits con mensajes descriptivos
4. Envíe un pull request

## 📞 Soporte

Para problemas o preguntas, por favor abra un issue en el repositorio del proyecto.