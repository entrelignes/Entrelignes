#!/bin/zsh
# Builds the small sound converter shipped with Entrelignes: resources/ffmpeg/ffmpeg
# (Apple Silicon, audio only, no network, licence LGPL 2.1 or later).
#   ./scripts/build-ffmpeg.sh
# Needs only Apple's command line tools. The two source packages are kept in
# build-ffmpeg/sources: publish them beside every release that contains this program (LGPL).
set -e
cd "${0:A:h}/.."
ROOT="$PWD"
WORK="$ROOT/build-ffmpeg"
SRC="$WORK/sources"
PREFIX="$WORK/lame"
OUT="$ROOT/resources/ffmpeg"

FFMPEG_VERSION=9.1
FFMPEG_SHA=1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433
LAME_VERSION=4.1
LAME_SHA=9e429838b6f7d222c1c8b13aba22adf51a3dbb5e85ef835a1a9dc3d17967bb11

[[ "$(uname -m)" == "arm64" ]] || { echo "This script needs an Apple Silicon Mac."; exit 1; }
export MACOSX_DEPLOYMENT_TARGET=11.0
JOBS="$(sysctl -n hw.ncpu)"
mkdir -p "$SRC" "$OUT"

fetch() { # url file sha256
  [[ -f "$SRC/$2" ]] || curl -fL --retry 3 -o "$SRC/$2" "$1"
  echo "$3  $SRC/$2" | shasum -a 256 -c - || { echo "Wrong checksum: $2"; exit 1; }
}
fetch "https://ffmpeg.org/releases/ffmpeg-$FFMPEG_VERSION.tar.xz" "ffmpeg-$FFMPEG_VERSION.tar.xz" "$FFMPEG_SHA"
fetch "https://downloads.sourceforge.net/project/lame/lame/$LAME_VERSION/lame-$LAME_VERSION.tar.gz" "lame-$LAME_VERSION.tar.gz" "$LAME_SHA"

rm -rf "$WORK/ffmpeg-$FFMPEG_VERSION" "$WORK/lame-$LAME_VERSION" "$PREFIX"
tar -xf "$SRC/lame-$LAME_VERSION.tar.gz" -C "$WORK"
tar -xf "$SRC/ffmpeg-$FFMPEG_VERSION.tar.xz" -C "$WORK"

echo "Building LAME…"
cd "$WORK/lame-$LAME_VERSION"
{ ./configure --prefix="$PREFIX" --disable-shared --enable-static --disable-frontend --disable-decoder \
    --disable-gtktest && make -j"$JOBS" && make install; } > "$WORK/lame.log" 2>&1 \
  || { tail -20 "$WORK/lame.log"; exit 1; }

echo "Building ffmpeg…"
cd "$WORK/ffmpeg-$FFMPEG_VERSION"
PCM=pcm_s16le,pcm_s16be,pcm_s24le,pcm_s32le,pcm_f32le,pcm_f64le,pcm_u8,pcm_mulaw,pcm_alaw
{ ./configure \
    --prefix=/usr/local \
    --disable-everything --disable-autodetect --disable-network --disable-doc --disable-debug \
    --disable-ffplay --disable-ffprobe --disable-shared --enable-static --enable-small \
    --disable-avdevice --disable-swscale \
    --enable-libmp3lame --extra-cflags="-I../lame/include" --extra-ldflags="-L../lame/lib" \
    --enable-protocol=file,pipe \
    --enable-demuxer=wav,mp3,concat,ffmetadata,flac,mov,aac \
    --enable-muxer=wav,mp3,mp4,ipod,flac,null \
    --enable-decoder=mp3,mp3float,aac,flac,$PCM \
    --enable-encoder=libmp3lame,aac,flac,pcm_s16le \
    --enable-parser=mpegaudio,aac,flac \
    --enable-bsf=aac_adtstoasc \
    --enable-filter=aresample,aformat,anull,atempo,loudnorm,volume \
  && make -j"$JOBS" ffmpeg; } > "$WORK/ffmpeg.log" 2>&1 \
  || { tail -30 "$WORK/ffmpeg.log" ffbuild/config.log; exit 1; }

strip -x ffmpeg
cp ffmpeg "$OUT/ffmpeg"
codesign --force --sign - "$OUT/ffmpeg"
cp COPYING.LGPLv2.1 "$OUT/COPYING.LGPLv2.1.txt"
"$OUT/ffmpeg" -hide_banner -L | head -4
ls -lh "$OUT/ffmpeg"
