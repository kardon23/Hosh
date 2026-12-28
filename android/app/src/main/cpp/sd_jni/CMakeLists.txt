cmake_minimum_required(VERSION 3.22.1)
project(sd_jni LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_C_VISIBILITY_PRESET hidden)
set(CMAKE_CXX_VISIBILITY_PRESET hidden)

if (NOT DEFINED SD_CPP_DIR)
    set(SD_CPP_DIR "${CMAKE_CURRENT_SOURCE_DIR}/stable-diffusion.cpp")
endif()

set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(SD_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(SD_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(SD_BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(SD_CUDA OFF CACHE BOOL "" FORCE)
set(SD_HIPBLAS OFF CACHE BOOL "" FORCE)
set(SD_VULKAN OFF CACHE BOOL "" FORCE)
set(SD_OPENCL OFF CACHE BOOL "" FORCE)
set(SD_METAL OFF CACHE BOOL "" FORCE)
set(SD_MUSA OFF CACHE BOOL "" FORCE)
set(SD_SYCL OFF CACHE BOOL "" FORCE)
set(SD_FLASH_ATTN ON CACHE BOOL "" FORCE)
set(SD_WEBP OFF CACHE BOOL "" FORCE)
set(SD_WEBM OFF CACHE BOOL "" FORCE)
set(CMAKE_DISABLE_PRECOMPILE_HEADERS ON CACHE BOOL "" FORCE)
set(GGML_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(GGML_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
set(GGML_LLAMAFILE OFF CACHE BOOL "" FORCE)
set(GGML_CPU_AARCH64 ON CACHE BOOL "" FORCE)

add_subdirectory("${SD_CPP_DIR}" sd_build EXCLUDE_FROM_ALL)

add_library(sd_jni SHARED
    sd_jni.cpp
)

target_include_directories(sd_jni PRIVATE
    "${SD_CPP_DIR}/include"
    "${SD_CPP_DIR}/thirdparty"
)

target_compile_options(sd_jni PRIVATE
    -O2
    -fexceptions
)

if (UNIX AND NOT APPLE)
    target_link_options(sd_jni PRIVATE
        -Wl,--exclude-libs,ALL
    )
endif()

find_library(log-lib log)

target_link_libraries(sd_jni PRIVATE
    stable-diffusion
    ${log-lib}
)
