import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'
import type { Pose } from './poses.ts'

export type Delegate = 'CPU' | 'GPU'
export type Model = 'lite' | 'full'
export interface Setup { base: string; count: 1 | 2; cpu?: boolean; model?: Model }
export type Message = Setup | { bitmap: ImageBitmap | VideoFrame; time: number }
export type Reply =
  | { ready: true; delegate: Delegate; model: Model }
  | { poses: Pose[]; inference: number }
  | { error: string }

/** Keep the same 33-joint model on both paths. The GPU also draws the game. */
export const modelFor = (setup: Setup): Model => setup.model ?? 'lite'

export async function open(setup: Setup, moduleWorker: boolean, delegate: Delegate = 'CPU') {
  const {base,count}=setup
  // In module workers MediaPipe falls back from importScripts to import().
  // Only the module build publishes ModuleFactory on globalThis in that case.
  const files = await FilesetResolver.forVisionTasks(base, moduleWorker)
  const model = modelFor(setup)
  return PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: `${base}/pose_landmarker_${model}.task`, delegate },
    runningMode: 'VIDEO', numPoses: count, outputSegmentationMasks: false,
    minPoseDetectionConfidence: .38, minPosePresenceConfidence: .38, minTrackingConfidence: .38,
  })
}

/** Bound uploads for high-resolution webcams, including the main-thread
 * fallback. Preserve the field of view and allow more pixels for two players. */
export function prepareInput(count:1|2) {
  let ctx:OffscreenCanvasRenderingContext2D|CanvasRenderingContext2D|null=null
  const limit=count===1?640:1152
  return (frame:VideoFrame|ImageBitmap|HTMLVideoElement) => {
    const w='displayWidth' in frame?frame.displayWidth:'videoWidth' in frame?frame.videoWidth:frame.width
    const h='displayHeight' in frame?frame.displayHeight:'videoHeight' in frame?frame.videoHeight:frame.height
    const ratio=limit/Math.max(w,h)
    if(ratio>=1)return frame
    const width=Math.max(1,Math.round(w*ratio)),height=Math.max(1,Math.round(h*ratio))
    if(!ctx || ctx.canvas.width!==width || ctx.canvas.height!==height) {
      if(typeof OffscreenCanvas!=='undefined')
        ctx=new OffscreenCanvas(width,height).getContext('2d',{alpha:false})
      else {
        const canvas=document.createElement('canvas')
        canvas.width=width
        canvas.height=height
        ctx=canvas.getContext('2d',{alpha:false})
      }
    }
    if(!ctx)return frame
    ctx.drawImage(frame,0,0,width,height)
    return ctx.canvas
  }
}

export function detect(model: PoseLandmarker, frame: TexImageSource, time: number): Pose[] {
  const result = model.detectForVideo(frame, time)
  return result.landmarks.map((screen, i) => ({ screen, world: result.worldLandmarks[i] }))
}
