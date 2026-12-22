import {apiFetch} from '../lib/apiFetch'
import React, { useState, useEffect } from 'react';
import { Loader2, Video as VideoIcon } from 'lucide-react';
import { getUserApiKey } from '../lib/gemini';

interface VideoPlayerProps {
  src: string;
  className?: string;
  controls?: boolean;
}

export default function VideoPlayer({ src, className = '', controls = false }: VideoPlayerProps) {
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    let objectUrl: string | null = null;
    let isMounted = true;

    const fetchVideo = async () => {
      let currentSrc = src;
      if (!currentSrc) {
        if (isMounted) {
          setLoading(false);
          setError(true);
        }
        return;
      }

      // If the URL contains /api/, normalize it to a relative path to avoid hostname/port mismatch
      const apiIndex = currentSrc.indexOf('/api/');
      if (apiIndex !== -1) {
        currentSrc = currentSrc.substring(apiIndex);
      }

      // If it's already a blob or data URL, or a local/relative path, use it directly (excluding /api/ endpoints which need headers)
      if (
        currentSrc.startsWith('blob:') || 
        currentSrc.startsWith('data:') || 
        (currentSrc.startsWith('/') && !currentSrc.startsWith('/api/')) || 
        (!currentSrc.startsWith('http') && !currentSrc.startsWith('/api/'))
      ) {
        if (isMounted) {
          setVideoUrl(currentSrc);
          setLoading(false);
        }
        return;
      }

      try {
        const userApiKey = await getUserApiKey();

        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (userApiKey) {
          headers['x-user-api-key'] = userApiKey;
        }

        let response;
        if (currentSrc.startsWith('/api/')) {
          response = await fetch(currentSrc, {
            method: 'GET',
            headers,
          });
        } else {
          response = await apiFetch('/api/proxy-video', {
            method: 'POST',
            headers,
            body: JSON.stringify({ url: currentSrc })
          });
        }

        if (!response.ok) {
          if (response.status === 404) {
            if (isMounted) {
              setExpired(true);
              setError(true);
            }
            return;
          }
          if (isMounted) {
            setError(true);
          }
          return;
        }

        const blob = await response.blob();
        objectUrl = URL.createObjectURL(blob);
        if (isMounted) {
          setVideoUrl(objectUrl);
        }
      } catch (_err) {
        if (isMounted) {
          setError(true);
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    fetchVideo();

    return () => {
      isMounted = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [src]);

  if (loading) {
    return (
      <div className={`flex items-center justify-center bg-slate-100 ${className}`}>
        <Loader2 className="animate-spin text-emerald-600" size={24} />
      </div>
    );
  }

  const isLegacyOrExpired = expired || src?.includes('generativelanguage.googleapis.com') || src?.includes('/api/video-data/v1_');

  if (error || !videoUrl) {
    return (
      <div className={`flex flex-col items-center justify-center p-4 bg-slate-900 text-slate-300 text-center ${className}`}>
        <VideoIcon size={32} className="text-slate-500 mb-2" />
        {isLegacyOrExpired ? (
          <div className="text-xs px-2 space-y-1">
            <p className="font-medium text-amber-500">انتهت صلاحية الفيديو المؤقت القديم</p>
            <p className="text-[10px] text-slate-400">يمكنك الضغط على زر إعادة التوليد لحفظ الفيديو بشكل دائم</p>
          </div>
        ) : (
          <span className="text-xs text-slate-500">فشل في تشغيل الفيديو</span>
        )}
      </div>
    );
  }

  return (
    <video 
      src={videoUrl} 
      className={className}
      muted={!controls}
      loop={!controls}
      playsInline
      autoPlay={!controls}
      controls={controls}
      onError={() => {
        setError(true);
      }}
      onMouseEnter={!controls ? (e) => e.currentTarget.play() : undefined}
      onMouseLeave={!controls ? (e) => e.currentTarget.pause() : undefined}
    />
  );
}
