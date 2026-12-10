@echo off
@rem Shim that delegates to the locally cached Gradle 8.4 installation.
@rem gradle-wrapper.jar is not used by modern Android Studio; this script
@rem calls the pre-extracted Gradle binary directly instead.

set GRADLE_BIN=C:\Users\kholi\.gradle\wrapper\dists\gradle-8.4-bin\1w5dpkrfk8irigvoxmyhowfim\gradle-8.4\bin\gradle.bat

if not exist "%GRADLE_BIN%" (
    echo ERROR: Gradle binary not found at %GRADLE_BIN%
    echo Please open the project in Android Studio once to re-download Gradle.
    exit /b 1
)

call "%GRADLE_BIN%" %*
