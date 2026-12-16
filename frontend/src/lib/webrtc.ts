export type CallMedia = "audio" | "video";

export function getIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: process.env.NEXT_PUBLIC_STUN_URL || "stun:stun.l.google.com:19302" },
  ];
  const turnUrl = process.env.NEXT_PUBLIC_TURN_URL;
  const turnUsername = process.env.NEXT_PUBLIC_TURN_USERNAME;
  const turnCredential = process.env.NEXT_PUBLIC_TURN_CREDENTIAL;
  if (turnUrl && turnUsername && turnCredential) {
    servers.push({ urls: turnUrl, username: turnUsername, credential: turnCredential });
  }
  return servers;
}

export async function captureCallMedia(media: CallMedia) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Calls require HTTPS and a browser that supports camera and microphone access.");
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: media === "video",
    });
  } catch (error) {
    const name = error instanceof DOMException ? error.name : "";
    if (name === "NotAllowedError" || name === "SecurityError") {
      throw new Error("Allow microphone and camera access in your browser settings to make this call.");
    }
    if (name === "NotFoundError") {
      throw new Error(`No ${media === "video" ? "camera or microphone" : "microphone"} was found.`);
    }
    if (name === "OverconstrainedError") {
      throw new Error("Your selected camera or microphone is unavailable.");
    }
    throw new Error("Could not access your microphone or camera. Check your device settings and try again.");
  }
}

export function createCallPeerConnection(
  onIceCandidate: (candidate: RTCIceCandidateInit | null) => void,
  onRemoteStream: (stream: MediaStream) => void,
  onConnectionState: (state: RTCPeerConnectionState) => void,
) {
  const peer = new RTCPeerConnection({ iceServers: getIceServers() });
  peer.onicecandidate = (event) => onIceCandidate(event.candidate?.toJSON() || null);
  peer.ontrack = (event) => {
    const stream = event.streams[0] || new MediaStream([event.track]);
    onRemoteStream(stream);
  };
  peer.onconnectionstatechange = () => onConnectionState(peer.connectionState);
  return peer;
}

export function stopCallStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

export function describeCallConnectionFailure() {
  const turnConfigured = Boolean(
    process.env.NEXT_PUBLIC_TURN_URL &&
      process.env.NEXT_PUBLIC_TURN_USERNAME &&
      process.env.NEXT_PUBLIC_TURN_CREDENTIAL,
  );
  return turnConfigured
    ? "The call connection failed. Check your network and try again."
    : "The call could not connect through your network. Configure TURN relay credentials and try again.";
}
