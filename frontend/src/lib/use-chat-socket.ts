"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChatSocketEvent, getChatSocketUrl } from "@/lib/chat-api";

export function useChatSocket(enabled: boolean, onEvent: (event: ChatSocketEvent) => void) {
  const eventHandler = useRef(onEvent);
  const socketRef = useRef<WebSocket | null>(null);
  const [connected, setConnected] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  useEffect(() => {
    eventHandler.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    if (!enabled) {
      setConnected(false);
      return;
    }

    let stopped = false;
    let socket: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let retryDelay = 1000;

    const scheduleReconnect = () => {
      if (stopped || retryTimer) return;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void connect();
      }, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 30000);
    };

    const connect = async () => {
      try {
        const url = await getChatSocketUrl();
        if (stopped) return;
        socket = new WebSocket(url);
        socketRef.current = socket;
        socket.onopen = () => {
          retryDelay = 1000;
          setConnected(true);
          setConnectionError(null);
        };
        socket.onmessage = (event) => {
          try {
            const parsed: unknown = JSON.parse(event.data);
            if (parsed && typeof parsed === "object" && "type" in parsed && typeof parsed.type === "string") {
              eventHandler.current(parsed as ChatSocketEvent);
            }
          } catch (error) {
            console.error("Could not parse chat websocket event.", error);
          }
        };
        socket.onerror = () => socket?.close();
        socket.onclose = () => {
          if (socketRef.current === socket) socketRef.current = null;
          setConnected(false);
          scheduleReconnect();
        };
      } catch (error) {
        setConnectionError(error instanceof Error ? error.message : "Could not connect to chat.");
        scheduleReconnect();
      }
    };

    void connect();
    return () => {
      stopped = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (socketRef.current === socket) socketRef.current = null;
      socket?.close();
      setConnected(false);
    };
  }, [enabled]);

  const sendEvent = useCallback((event: Record<string, unknown>) => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(event));
    return true;
  }, []);

  return { connected, connectionError, sendEvent };
}
