"use client";

import { useEffect, useRef, useState } from "react";

const FALLBACK_STARS = [
  { top: "7%", left: "9%", size: 12, delay: "0s", duration: "4.2s", sparkle: true },
  { top: "14%", left: "26%", size: 5, delay: "1.1s", duration: "5.1s", sparkle: false },
  { top: "9%", left: "48%", size: 10, delay: "0.6s", duration: "4.8s", sparkle: true },
  { top: "18%", left: "69%", size: 6, delay: "1.9s", duration: "3.9s", sparkle: false },
  { top: "11%", left: "87%", size: 14, delay: "0.3s", duration: "5.4s", sparkle: true },
  { top: "28%", left: "14%", size: 6, delay: "2.2s", duration: "4.6s", sparkle: false },
  { top: "32%", left: "82%", size: 8, delay: "1.5s", duration: "4.1s", sparkle: true },
  { top: "44%", left: "5%", size: 10, delay: "0.8s", duration: "5.6s", sparkle: true },
  { top: "52%", left: "92%", size: 6, delay: "2.6s", duration: "4.4s", sparkle: false },
  { top: "66%", left: "18%", size: 8, delay: "1.3s", duration: "4.9s", sparkle: true },
  { top: "71%", left: "77%", size: 12, delay: "0.4s", duration: "5.2s", sparkle: true },
  { top: "82%", left: "34%", size: 5, delay: "2.1s", duration: "4.3s", sparkle: false },
  { top: "88%", left: "62%", size: 9, delay: "0.9s", duration: "4.7s", sparkle: true },
  { top: "78%", left: "90%", size: 6, delay: "1.7s", duration: "5.0s", sparkle: false },
];

const VERTEX_SHADER = `
  attribute vec2 a_pos;
  varying vec2 v_uv;
  void main() {
    v_uv = a_pos * 0.5 + 0.5;
    v_uv.y = 1.0 - v_uv.y;
    gl_Position = vec4(a_pos, 0.0, 1.0);
  }
`;

// Luma-keys out the black background and re-tints extracted stars into warm champagne-gold starlight
const FRAGMENT_SHADER = `
  precision mediump float;
  uniform sampler2D u_tex;
  uniform vec2 u_mouse;
  varying vec2 v_uv;

  void main() {
    vec2 uv = clamp(v_uv + u_mouse * 0.014, 0.0, 1.0);
    vec4 tex = texture2D(u_tex, uv);

    float luma = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
    // Strip black background cleanly, keeping only bright stars and subtle golden dust
    float starAlpha = smoothstep(0.16, 0.68, luma);

    // Soft radial vignette so edges dissolve seamlessly into #FAF7F2 warm ivory
    float edgeDist = distance(v_uv, vec2(0.5, 0.45));
    float vignette = 1.0 - smoothstep(0.32, 0.78, edgeDist);

    // Tint into warm bronze-amber & champagne gold
    vec3 warmStar = mix(vec3(0.76, 0.49, 0.16), vec3(0.98, 0.82, 0.44), smoothstep(0.2, 0.9, luma));
    float finalAlpha = starAlpha * vignette * 0.62;

    gl_FragColor = vec4(warmStar * finalAlpha, finalAlpha);
  }
`;

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function StarlightBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [shaderReady, setShaderReady] = useState(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;

    const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true });
    if (!gl) return;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) return;

    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;

    gl.useProgram(program);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );

    const aPos = gl.getAttribLocation(program, "a_pos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const uMouse = gl.getUniformLocation(program, "u_mouse");
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    let targetMouseX = 0;
    let targetMouseY = 0;
    let curMouseX = 0;
    let curMouseY = 0;

    const onPointerMove = (e: PointerEvent) => {
      targetMouseX = (e.clientX / window.innerWidth - 0.5) * 2;
      targetMouseY = (e.clientY / window.innerHeight - 0.5) * 2;
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    };

    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointerMove, { passive: true });

    let rafId = 0;
    let markedReady = false;

    const render = () => {
      curMouseX += (targetMouseX - curMouseX) * 0.05;
      curMouseY += (targetMouseY - curMouseY) * 0.05;

      if (video.readyState >= video.HAVE_CURRENT_DATA) {
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
        if (uMouse) gl.uniform2f(uMouse, curMouseX, curMouseY);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        if (!markedReady) {
          markedReady = true;
          setShaderReady(true);
        }
      }
      rafId = requestAnimationFrame(render);
    };

    void video.play().catch(() => {});
    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
      gl.deleteTexture(texture);
      gl.deleteBuffer(buf);
      gl.deleteProgram(program);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden select-none"
    >
      {/* Hidden source video sampled by WebGL shader (never shown raw) */}
      <video
        ref={videoRef}
        src="/media/starlight.mp4"
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        className="hidden"
      />

      {/* WebGL luma-keyed warm-gold starlight compositor */}
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 h-full w-full transition-opacity duration-700 ${
          shaderReady ? "opacity-100" : "opacity-0"
        }`}
      />

      {/* Warm champagne halos */}
      <div className="animate-float-slow absolute -top-24 left-1/4 h-96 w-96 rounded-full bg-amber-200/20 blur-3xl" />
      <div
        className="animate-float-slow absolute top-1/3 -right-20 h-80 w-80 rounded-full bg-orange-100/25 blur-3xl"
        style={{ animationDelay: "2.5s" }}
      />
      <div
        className="animate-float-slow absolute -bottom-24 left-1/3 h-96 w-96 rounded-full bg-yellow-100/20 blur-3xl"
        style={{ animationDelay: "4s" }}
      />

      {/* Delicate SVG starlight motes (always visible as instant backdrop & crisp foreground accents) */}
      {FALLBACK_STARS.map((star, idx) => (
        <span
          key={idx}
          className="animate-twinkle absolute"
          style={{
            top: star.top,
            left: star.left,
            animationDelay: star.delay,
            animationDuration: star.duration,
          }}
        >
          {star.sparkle ? (
            <svg
              width={star.size}
              height={star.size}
              viewBox="0 0 24 24"
              fill="none"
              className="text-amber-500/55 drop-shadow-[0_0_6px_rgba(217,119,6,0.35)]"
            >
              <path
                d="M12 1L14.3 9.7L23 12L14.3 14.3L12 23L9.7 14.3L1 12L9.7 9.7L12 1Z"
                fill="currentColor"
              />
            </svg>
          ) : (
            <span
              className="block rounded-full bg-amber-500/45 shadow-[0_0_8px_rgba(217,119,6,0.35)]"
              style={{ width: star.size, height: star.size }}
            />
          )}
        </span>
      ))}
    </div>
  );
}
