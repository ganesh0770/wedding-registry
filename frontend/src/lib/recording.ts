import {
  abortCallRecording,
  getCallRecordingPartUrl,
  startCallRecording,
  stopCallRecording,
} from "@/lib/call-recording-api";

const PART_SIZE_BYTES = 5 * 1024 * 1024;
const MAX_QUEUED_BYTES = 100 * 1024 * 1024;

interface UploadedPart {
  part_number: number;
  etag: string;
}

interface RecordingStream {
  stream: MediaStream;
  cleanup: () => void;
}

function chooseMimeType(media: "audio" | "video") {
  if (!("MediaRecorder" in window)) {
    throw new Error("This browser does not support call recording.");
  }
  const candidates =
    media === "video"
      ? ["video/webm;codecs=vp8,opus", "video/webm", "video/mp4"]
      : ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  const mimeType = candidates.find((candidate) => MediaRecorder.isTypeSupported(candidate));
  if (!mimeType) {
    throw new Error("This browser does not support a compatible recording format.");
  }
  return mimeType;
}

async function createRecordingStream(
  localStream: MediaStream,
  remoteStream: MediaStream,
  media: "audio" | "video",
): Promise<RecordingStream> {
  if (!window.AudioContext) {
    throw new Error("This browser does not support audio mixing for call recording.");
  }
  const audioContext = new AudioContext();
  await audioContext.resume();
  const destination = audioContext.createMediaStreamDestination();
  const sources: MediaStreamAudioSourceNode[] = [];
  for (const stream of [localStream, remoteStream]) {
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length) {
      const source = audioContext.createMediaStreamSource(new MediaStream(audioTracks));
      source.connect(destination);
      sources.push(source);
    }
  }
  if (!destination.stream.getAudioTracks().length) {
    await audioContext.close();
    throw new Error("No call audio is available to record.");
  }

  const tracks = [...destination.stream.getAudioTracks()];
  let stopVideo: (() => void) | null = null;
  if (media === "video") {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context || typeof canvas.captureStream !== "function") {
      await audioContext.close();
      throw new Error("This browser cannot record video calls. Audio-only recording is still available.");
    }
    canvas.width = 1280;
    canvas.height = 720;
    const videos = [localStream, remoteStream].map((stream) => {
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      void video.play().catch(() => undefined);
      return video;
    });
    let frame = 0;
    const draw = () => {
      context.fillStyle = "#1c1917";
      context.fillRect(0, 0, canvas.width, canvas.height);
      videos.forEach((video, index) => {
        if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.videoWidth === 0) return;
        const x = index * (canvas.width / 2);
        context.drawImage(video, x, 0, canvas.width / 2, canvas.height);
      });
      frame = window.requestAnimationFrame(draw);
    };
    draw();
    tracks.push(...canvas.captureStream(24).getVideoTracks());
    stopVideo = () => {
      window.cancelAnimationFrame(frame);
      videos.forEach((video) => {
        video.pause();
        video.srcObject = null;
      });
    };
  }

  return {
    stream: new MediaStream(tracks),
    cleanup: () => {
      stopVideo?.();
      tracks.forEach((track) => track.stop());
      sources.forEach((source) => source.disconnect());
      void audioContext.close();
    },
  };
}

export class CallRecordingSession {
  readonly recordingId: string;
  readonly contentType: string;
  private readonly callId: string;
  private readonly recorder: MediaRecorder;
  private readonly stream: RecordingStream;
  private readonly startedAt: number;
  private nextPartNumber = 1;
  private parts: UploadedPart[] = [];
  private chunks: Blob[] = [];
  private bufferedBytes = 0;
  private queuedBytes = 0;
  private uploadChain: Promise<void> = Promise.resolve();
  private uploadError: Error | null = null;
  private stopPromise: Promise<void> | null = null;

  private constructor(
    callId: string,
    recordingId: string,
    contentType: string,
    recorder: MediaRecorder,
    stream: RecordingStream,
  ) {
    this.callId = callId;
    this.recordingId = recordingId;
    this.contentType = contentType;
    this.recorder = recorder;
    this.stream = stream;
    this.startedAt = Date.now();
    recorder.addEventListener("dataavailable", this.handleData);
    recorder.addEventListener("error", this.handleError);
    recorder.start(10_000);
  }

  static async start(
    callId: string,
    localStream: MediaStream,
    remoteStream: MediaStream,
    media: "audio" | "video",
  ) {
    const contentType = chooseMimeType(media);
    const recordingStream = await createRecordingStream(localStream, remoteStream, media);
    let recordingId: string | null = null;
    try {
      const result = await startCallRecording(callId, contentType);
      recordingId = result.recording_id;
      const recorder = new MediaRecorder(recordingStream.stream, { mimeType: contentType });
      return new CallRecordingSession(
        callId,
        recordingId,
        contentType,
        recorder,
        recordingStream,
      );
    } catch (error) {
      recordingStream.cleanup();
      if (recordingId) await abortCallRecording(callId, recordingId).catch(() => undefined);
      throw error;
    }
  }

  private handleData = (event: BlobEvent) => {
    if (!event.data.size) return;
    this.chunks.push(event.data);
    this.bufferedBytes += event.data.size;
    if (this.bufferedBytes >= PART_SIZE_BYTES) this.enqueueBufferedPart();
    if (this.queuedBytes + this.bufferedBytes > MAX_QUEUED_BYTES) {
      this.uploadError = new Error("The recording upload is too slow. Stop and try again on a stable connection.");
      if (this.recorder.state === "recording") this.recorder.stop();
    }
  };

  private handleError = () => {
    this.uploadError = new Error("The browser could not continue recording this call.");
    if (this.recorder.state === "recording") this.recorder.stop();
  };

  private enqueueBufferedPart() {
    if (!this.bufferedBytes) return;
    const blob = new Blob(this.chunks, { type: this.contentType });
    this.chunks = [];
    this.bufferedBytes = 0;
    const partNumber = this.nextPartNumber++;
    this.queuedBytes += blob.size;
    this.uploadChain = this.uploadChain.then(async () => {
      if (this.uploadError) return;
      try {
        const { upload_url: uploadUrl } = await getCallRecordingPartUrl(
          this.callId,
          this.recordingId,
          partNumber,
        );
        const response = await fetch(uploadUrl, { method: "PUT", body: blob });
        if (!response.ok) throw new Error(`Recording upload failed (HTTP ${response.status}).`);
        const etag = response.headers.get("ETag");
        if (!etag) {
          throw new Error("R2 CORS must expose the ETag response header for recording uploads.");
        }
        this.parts.push({ part_number: partNumber, etag });
      } catch (error) {
        this.uploadError = error instanceof Error ? error : new Error("Recording upload failed.");
        if (this.recorder.state === "recording") this.recorder.stop();
      } finally {
        this.queuedBytes -= blob.size;
      }
    });
  }

  async stopAndFinalize() {
    if (this.stopPromise) return this.stopPromise;
    this.stopPromise = this.finish();
    return this.stopPromise;
  }

  private async finish() {
    if (this.recorder.state !== "inactive") {
      await new Promise<void>((resolve) => {
        this.recorder.addEventListener("stop", () => resolve(), { once: true });
        this.recorder.stop();
      });
    }
    this.enqueueBufferedPart();
    await this.uploadChain;
    this.stream.cleanup();
    if (this.uploadError) {
      await abortCallRecording(this.callId, this.recordingId).catch(() => undefined);
      throw this.uploadError;
    }
    if (!this.parts.length) {
      await abortCallRecording(this.callId, this.recordingId);
      throw new Error("The recording did not contain any audio.");
    }
    await stopCallRecording(this.callId, {
      recording_id: this.recordingId,
      duration_seconds: Math.max(1, Math.round((Date.now() - this.startedAt) / 1000)),
      parts: this.parts.sort((a, b) => a.part_number - b.part_number),
    });
  }

  async abort() {
    if (this.recorder.state !== "inactive") {
      await new Promise<void>((resolve) => {
        this.recorder.addEventListener("stop", () => resolve(), { once: true });
        this.recorder.stop();
      });
    }
    await this.uploadChain;
    this.stream.cleanup();
    await abortCallRecording(this.callId, this.recordingId).catch(() => undefined);
  }
}
