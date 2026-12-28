#!/usr/bin/env python3
"""Applies tested Android NDK r27c compatibility patches to stable-diffusion.cpp."""

import sys
from pathlib import Path


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("Usage: patch-sd-android.py <stable-diffusion.cpp-dir>")

    sd_root = Path(sys.argv[1])

    # 1. Android API < 28 lacks posix_spawn; fall back to fork + dup2 + execvp.
    ff = sd_root / "src/dgl/ops/ffmpeg_process.cpp"
    if ff.exists():
        txt = ff.read_text(encoding="utf-8")
        old = (
            "            posix_spawn_file_actions_t actions;\n"
            "            if (posix_spawn_file_actions_init(&actions))\n"
            '                throw std::runtime_error("cannot initialize FFmpeg process actions");\n'
            "            const auto status = posix_spawn_file_actions_adddup2(&actions, in.reader, STDIN_FILENO) |\n"
            "                                posix_spawn_file_actions_adddup2(&actions, out.writer, STDOUT_FILENO) |\n"
            "                                posix_spawn_file_actions_adddup2(&actions, err.writer, STDERR_FILENO);\n"
            "            if (status) {\n"
            "                posix_spawn_file_actions_destroy(&actions);\n"
            '                throw std::runtime_error("cannot configure FFmpeg standard streams");\n'
            "            }\n"
            "#ifdef __APPLE__\n"
            "            auto env = *_NSGetEnviron();\n"
            "#else\n"
            "            auto env = environ;\n"
            "#endif\n"
            "            const auto error = posix_spawn(&pid_, program.c_str(), &actions, nullptr, argv.data(), env);\n"
            "            posix_spawn_file_actions_destroy(&actions);\n"
            "            if (error)\n"
            '                throw std::runtime_error("cannot start FFmpeg (OS error " + std::to_string(error) + ")");'
        )
        new = (
            "#if defined(__ANDROID__) && (__ANDROID_API__ < 28)\n"
            "            pid_ = ::fork();\n"
            "            if (pid_ < 0)\n"
            '                throw std::runtime_error("cannot start FFmpeg (fork error " + std::to_string(errno) + ")");\n'
            "            if (pid_ == 0) {\n"
            "                if (::dup2(in.reader, STDIN_FILENO) < 0 ||\n"
            "                    ::dup2(out.writer, STDOUT_FILENO) < 0 ||\n"
            "                    ::dup2(err.writer, STDERR_FILENO) < 0) {\n"
            "                    ::_exit(127);\n"
            "                }\n"
            "                ::execvp(program.c_str(), argv.data());\n"
            "                ::_exit(127);\n"
            "            }\n"
            "#else\n"
            + old
            + "\n#endif"
        )
        if "__ANDROID_API__ < 28" not in txt and old in txt:
            ff.write_text(txt.replace(old, new, 1), encoding="utf-8")
            print("Patched ffmpeg_process.cpp for Android API < 28")

    # 2. Upstream name_conversion.cpp relies on transitive <set> not present in NDK r27c libc++.
    nc = sd_root / "src/name_conversion.cpp"
    if nc.exists():
        nctxt = nc.read_text(encoding="utf-8")
        if "#include <set>" not in nctxt:
            nc.write_text("#include <set>\n" + nctxt, encoding="utf-8")
            print("Patched name_conversion.cpp with #include <set>")


if __name__ == "__main__":
    main()
