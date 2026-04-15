import React, { useState, useEffect } from 'react';
import { Loader2, Video as VideoIcon } from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { doc, getDoc } from 'firebase/firestore';

interface VideoPlayerProps {
  src: string;
  className?: string;
  controls?: boolean;
}

export default function VideoPlayer({ src, className = '', controls = false }: VideoPlayerProps) {
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let objectUrl: string | null = null;

    const fetchVideo = async () => {
      if (!src) {
        setLoading(false);
        setError(true);
        return;
      }

      // If it's already a blob or data URL, use it directly
      if (src.startsWith('blob:') || src.startsWith('data:')) {
        setVideoUrl(src);
        setLoading(false);
        return;
      }

      try {
        let userApiKey = null;
        if (auth.currentUser) {
          const userDoc = await getDoc(doc(db, 'users', auth.currentUser.uid));
          if (userDoc.exists() && userDoc.data().geminiApiKey) {
            userApiKey = userDoc.data().geminiApiKey;
          }
        }

        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (userApiKey) {
          headers['x-user-api-key'] = userApiKey;
        }

        const response = await fetch('/api/proxy-video', {
          method: 'POST',
          headers,
          body: JSON.stringify({ url: src })
        });

        if (!response.ok) {
          const text = await response.text();
          console.error('Video fetch failed:', response.status, text);
          throw new Error(`Failed to fetch video: ${response.status} ${response.statusText}`);
        }

        const blob = await response.blob();
        objectUrl = URL.createObjectURL(blob);
        setVideoUrl(objectUrl);
      } catch (err) {
        console.error('Error fetching video:', err);
        setError(true);
      } finally {
        setLoading(false);
      }
    };

    fetchVideo();

    return () => {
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

  if (error || !videoUrl) {
    return (
      <div className={`flex items-center justify-center bg-slate-100 text-slate-400 ${className}`}>
        <VideoIcon size={32} />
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
      controls={controls}
      onMouseEnter={!controls ? (e) => e.currentTarget.play() : undefined}
      onMouseLeave={!controls ? (e) => e.currentTarget.pause() : undefined}
    />
  );
}
