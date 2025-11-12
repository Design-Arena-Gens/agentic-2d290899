'use client';

import Image from 'next/image';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';

type ImageClip = {
  id: string;
  file: File;
  url: string;
  duration: number;
};

type ResolutionOption = {
  label: string;
  value: string;
};

const RESOLUTION_OPTIONS: ResolutionOption[] = [
  { label: '720p (1280×720)', value: '1280x720' },
  { label: '1080p (1920×1080)', value: '1920x1080' },
  { label: 'Square (1080×1080)', value: '1080x1080' },
  { label: 'Portrait (1080×1920)', value: '1080x1920' },
];

const FPS_OPTIONS = [24, 30, 60];

function createId(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export function ImageToVideoApp() {
  const ffmpegRef = useRef<FFmpeg | null>(null);
  const [isFFmpegReady, setIsFFmpegReady] = useState(false);
  const [ffmpegError, setFFmpegError] = useState<string | null>(null);
  const [clips, setClips] = useState<ImageClip[]>([]);
  const [resolution, setResolution] = useState(RESOLUTION_OPTIONS[0].value);
  const [fps, setFps] = useState<number>(FPS_OPTIONS[1]);
  const [processing, setProcessing] = useState(false);
  const [loadProgress, setLoadProgress] = useState(0);
  const [buildProgress, setBuildProgress] = useState(0);
  const [outputUrl, setOutputUrl] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const clipsRef = useRef<ImageClip[]>([]);
  const outputUrlRef = useRef<string | null>(null);

  useEffect(() => {
    const loadFFmpeg = async () => {
      try {
        setStatusMessage('Loading FFmpeg (first load can take ~20s)…');
        const ffmpeg = new FFmpeg();

        ffmpeg.on('log', ({ message }) => {
          if (message?.toLowerCase()?.includes('download')) {
            setStatusMessage(message);
          }
        });

        ffmpeg.on('progress', ({ progress }) => {
          setLoadProgress(Math.round(progress * 100));
        });

        await ffmpeg.load();
        ffmpegRef.current = ffmpeg;
        setIsFFmpegReady(true);
        setStatusMessage('Ready to convert images into video.');
      } catch (error) {
        console.error(error);
        setFFmpegError(
          'Failed to initialize FFmpeg. Please reload the page and check your network connection.'
        );
      }
    };

    loadFFmpeg();
  }, []);

  useEffect(() => {
    clipsRef.current = clips;
  }, [clips]);

  useEffect(() => {
    outputUrlRef.current = outputUrl;
  }, [outputUrl]);

  useEffect(() => {
    return () => {
      clipsRef.current.forEach((clip) => URL.revokeObjectURL(clip.url));
      if (outputUrlRef.current) {
        URL.revokeObjectURL(outputUrlRef.current);
      }
      ffmpegRef.current?.terminate();
    };
  }, []);

  const onFilesSelected = useCallback((files: FileList | null) => {
    if (!files?.length) return;

    setOutputUrl((previous) => {
      if (previous) {
        URL.revokeObjectURL(previous);
      }
      return null;
    });

    const nextClips = Array.from(files)
      .filter((file) => file.type.startsWith('image/'))
      .map((file) => ({
        id: createId('clip'),
        file,
        url: URL.createObjectURL(file),
        duration: 4,
      }));

    if (!nextClips.length) {
      setStatusMessage('Please select image files (PNG, JPEG, or WebP).');
      return;
    }

    setClips((prev) => [...prev, ...nextClips]);
  }, []);

  const handleDrop = useCallback(
    (event: React.DragEvent<HTMLLabelElement>) => {
      event.preventDefault();
      if (event.dataTransfer.files?.length) {
        onFilesSelected(event.dataTransfer.files);
      }
    },
    [onFilesSelected]
  );

  const handleDurationChange = useCallback((id: string, duration: number) => {
    setClips((prev) =>
      prev.map((clip) => (clip.id === id ? { ...clip, duration } : clip))
    );
  }, []);

  const handleRemove = useCallback((id: string) => {
    setClips((prev) => {
      const next = prev.filter((clip) => clip.id !== id);
      const removed = prev.find((clip) => clip.id === id);
      if (removed) {
        URL.revokeObjectURL(removed.url);
      }
      return next;
    });
  }, []);

  const moveClip = useCallback((index: number, direction: -1 | 1) => {
    setClips((prev) => {
      const next = [...prev];
      const target = index + direction;
      if (target < 0 || target >= next.length) return prev;
      const [removed] = next.splice(index, 1);
      next.splice(target, 0, removed);
      return next;
    });
  }, []);

  const totalDuration = useMemo(
    () => clips.reduce((sum, clip) => sum + clip.duration, 0),
    [clips]
  );

  const generateVideo = useCallback(async () => {
    if (!clips.length || !ffmpegRef.current) return;
    const ffmpeg = ffmpegRef.current;

    setProcessing(true);
    setBuildProgress(0);
    setStatusMessage('Preparing frames…');

    try {
      const [width, height] = resolution.split('x').map((value) => parseInt(value, 10));

      ffmpeg.on('progress', ({ progress }) => {
        setBuildProgress(Math.min(100, Math.round(progress * 100)));
      });

      // Cleanup from previous runs
      try {
        await ffmpeg.deleteFile('concat.txt');
      } catch {
        /* ignore */
      }
      try {
        await ffmpeg.deleteFile('output.mp4');
      } catch {
        /* ignore */
      }

      const concatEntries: string[] = [];
      for (let index = 0; index < clips.length; index += 1) {
        const clip = clips[index];
        const inputFileName = `input-${index}${clip.file.name.substring(
          clip.file.name.lastIndexOf('.')
        )}`;
        const outputSegment = `segment-${index}.mp4`;

        const data = await fetchFile(clip.file);
        await ffmpeg.writeFile(inputFileName, data);

        concatEntries.push(`file ${outputSegment}`);

        const vf = [
          `scale=${width}:${height}:force_original_aspect_ratio=decrease`,
          `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`,
        ].join(',');

        setStatusMessage(`Encoding clip ${index + 1} of ${clips.length}…`);

        await ffmpeg.exec([
          '-loop',
          '1',
          '-t',
          clip.duration.toFixed(2),
          '-i',
          inputFileName,
          '-vf',
          vf,
          '-r',
          String(fps),
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-pix_fmt',
          'yuv420p',
          '-y',
          outputSegment,
        ]);

        await ffmpeg.deleteFile(inputFileName);
      }

      await ffmpeg.writeFile('concat.txt', concatEntries.join('\n'));

      setStatusMessage('Concatenating segments…');

      await ffmpeg.exec([
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        'concat.txt',
        '-c',
        'copy',
        '-y',
        'output.mp4',
      ]);

      const outputData = await ffmpeg.readFile('output.mp4');
      const binary =
        outputData instanceof Uint8Array
          ? outputData
          : new TextEncoder().encode(outputData);
      const videoBuffer =
        binary.byteOffset === 0 && binary.byteLength === binary.buffer.byteLength
          ? binary.buffer
          : binary.buffer.slice(binary.byteOffset, binary.byteOffset + binary.byteLength);
      const videoBlob = new Blob([videoBuffer as ArrayBuffer], { type: 'video/mp4' });
      const url = URL.createObjectURL(videoBlob);
      setOutputUrl((previous) => {
        if (previous) {
          URL.revokeObjectURL(previous);
        }
        return url;
      });
      setStatusMessage('Video ready! Download or preview below.');
    } catch (error) {
      console.error(error);
      setStatusMessage('Something went wrong while building the video.');
    } finally {
      setProcessing(false);
      setBuildProgress(0);

      // cleanup generated segment files
      for (let index = 0; index < clips.length; index += 1) {
        const segmentName = `segment-${index}.mp4`;
        try {
          await ffmpegRef.current?.deleteFile(segmentName);
        } catch {
          /* ignore */
        }
      }
    }
  }, [clips, fps, resolution]);

  const isGenerateDisabled = !isFFmpegReady || !clips.length || processing;

  return (
    <div className="app-shell">
      <header>
        <div>
          <h1>Image ➜ Video Studio</h1>
          <p>Create a share-ready MP4 from your images directly in your browser.</p>
        </div>
        <div className="status">
          {ffmpegError ? (
            <span className="status-error">{ffmpegError}</span>
          ) : (
            <span>{statusMessage}</span>
          )}
        </div>
      </header>

      <section className="uploader">
        <label
          className="dropzone"
          onDragOver={(event) => event.preventDefault()}
          onDrop={handleDrop}
        >
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            onChange={(event) => onFilesSelected(event.target.files)}
          />
          <span>
            <strong>Drop images</strong> or click to browse. Supported formats: PNG, JPG, WebP, GIF.
          </span>
        </label>
        {isFFmpegReady ? (
          <div className="ready-indicator">
            <span className="dot success" /> FFmpeg is ready
          </div>
        ) : (
          <div className="ready-indicator">
            <span className="dot" /> Loading FFmpeg… {loadProgress}%
          </div>
        )}
      </section>

      {clips.length > 0 && (
        <section className="settings">
          <div className="section-heading">
            <h2>Timeline</h2>
            <span className="badge">{clips.length} clips · {totalDuration.toFixed(1)}s</span>
          </div>
          <ul className="clip-list">
            {clips.map((clip, index) => (
              <li key={clip.id} className="clip-item">
                <div className="thumb">
                  <Image
                    src={clip.url}
                    alt={`Clip ${index + 1}`}
                    fill
                    sizes="88px"
                    unoptimized
                  />
                </div>
                <div className="clip-meta">
                  <div className="clip-title">
                    <span>#{index + 1}</span>
                    <strong>{clip.file.name}</strong>
                  </div>
                  <div className="controls">
                    <label>
                      Duration: <span>{clip.duration.toFixed(1)}s</span>
                    </label>
                    <input
                      type="range"
                      min={1}
                      max={20}
                      step={0.5}
                      value={clip.duration}
                      onChange={(event) =>
                        handleDurationChange(clip.id, Number(event.target.value))
                      }
                    />
                  </div>
                </div>
                <div className="actions">
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => moveClip(index, -1)}
                    disabled={index === 0 || processing}
                    aria-label="Move clip earlier"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => moveClip(index, 1)}
                    disabled={index === clips.length - 1 || processing}
                    aria-label="Move clip later"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="icon-btn danger"
                    onClick={() => handleRemove(clip.id)}
                    disabled={processing}
                    aria-label="Remove clip"
                  >
                    ✕
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="grid">
            <label className="field">
              <span>Resolution</span>
              <select
                value={resolution}
                onChange={(event) => setResolution(event.target.value)}
                disabled={processing}
              >
                {RESOLUTION_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Frames per second</span>
              <select
                value={fps}
                onChange={(event) => setFps(Number(event.target.value))}
                disabled={processing}
              >
                {FPS_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option} fps
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>
      )}

      <section className="actions-bar">
        <button
          type="button"
          className="primary"
          disabled={isGenerateDisabled}
          onClick={generateVideo}
        >
          {processing ? 'Building video…' : 'Generate MP4'}
        </button>
        <button
          type="button"
          className="ghost"
          onClick={() => {
            setClips((previous) => {
              previous.forEach((clip) => URL.revokeObjectURL(clip.url));
              return [];
            });
            setOutputUrl((previous) => {
              if (previous) {
                URL.revokeObjectURL(previous);
              }
              return null;
            });
            setStatusMessage('Timeline cleared.');
          }}
          disabled={!clips.length || processing}
        >
          Clear timeline
        </button>
      </section>

      {processing && (
        <div className="progress">
          <div className="progress-bar" style={{ width: `${buildProgress}%` }} />
        </div>
      )}

      {outputUrl && (
        <section className="result">
          <div className="section-heading">
            <h2>Result</h2>
            <span className="badge success">MP4 ready</span>
          </div>
          <video src={outputUrl} controls playsInline />
          <a className="primary" href={outputUrl} download="image-to-video.mp4">
            Download Video
          </a>
        </section>
      )}
    </div>
  );
}
