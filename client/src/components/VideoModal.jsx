import { useEffect } from "react";
import "../styles/videomodal.css";

export const DEMO_VIDEO_ID = "0bvLObxneBU";

// In-page player for the recorded live session. The iframe only exists while
// the modal is open, so closing it stops playback.
const VideoModal = ({ onClose }) => {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return (
    <div className="rp-modal" role="dialog" aria-modal="true" aria-label="Restart Options demo video" onClick={onClose}>
      <div className="rp-modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="rp-modal-head">
          <span>See it in action · live paper session</span>
          <button className="rp-modal-close" onClick={onClose} aria-label="Close video">
            ✕
          </button>
        </div>
        <div className="rp-video">
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${DEMO_VIDEO_ID}?autoplay=1&rel=0&modestbranding=1&playsinline=1`}
            title="Restart Options demo"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
          />
        </div>
      </div>
    </div>
  );
};

export default VideoModal;
