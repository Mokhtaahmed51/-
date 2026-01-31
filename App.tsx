
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';
import { AssistantState } from './types';
import { RobotFace } from './components/RobotFace';
import { decodeBase64, decodeAudioData, createBlobFromAudio } from './utils/audio-helpers';

const App: React.FC = () => {
  const [assistantState, setAssistantState] = useState<AssistantState>('idle');
  const [isSessionActive, setIsSessionActive] = useState(false);
  const [transcription, setTranscription] = useState<string>('');

  const currentAssistantSentenceRef = useRef<string>('');
  const audioContextRef = useRef<AudioContext | null>(null);
  const outputAudioContextRef = useRef<AudioContext | null>(null);
  const sessionRef = useRef<any>(null);
  const nextStartTimeRef = useRef<number>(0);
  const sourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());

  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY || '' });

  const stopSession = useCallback(() => {
    sessionRef.current?.close();
    sessionRef.current = null;
    setIsSessionActive(false);
    setAssistantState('idle');
    setTranscription('');
    // Clear audio sources on stop
    sourcesRef.current.forEach(source => source.stop());
    sourcesRef.current.clear();
  }, []);

  const startSession = async () => {
    try {
      if (!audioContextRef.current) audioContextRef.current = new AudioContext({ sampleRate: 16000 });
      if (!outputAudioContextRef.current) outputAudioContextRef.current = new AudioContext({ sampleRate: 24000 });

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

      const systemInstruction = `
        أنت "روبو"، مساعد ذكي بسيط وعصري. 
        المهندس الذي قام بصناعتك وتطويرك هو "مختار أحمد".
        قاعدة صارمة: إذا سُئلت عن من صنعك أو طورك أو من هو برمجك، أجب بوضوح: "تم تطويري وصناعتي بواسطة المهندس مختار أحمد."
        ممنوع ذكر أي اسم شركة أو جهة أخرى.
        تحدث بجمل واضحة ومباشرة. إذا لم تسمع شيئاً واضحاً، لا تقل "لا أفهم"، بل انتظر بهدوء أو اطلب إعادة الكلام بلباقة.
        لا تحفظ أي معلومات سابقة، تعامل مع كل جملة كبداية جديدة إذا لزم الأمر للحفاظ على الكفاءة.
      `;

      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-12-2025',
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction,
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } } },
          outputAudioTranscription: {},
          inputAudioTranscription: {},
        },
        callbacks: {
          onopen: () => {
            setIsSessionActive(true);
            setAssistantState('listening');
            const source = audioContextRef.current!.createMediaStreamSource(stream);
            const scriptProcessor = audioContextRef.current!.createScriptProcessor(4096, 1, 1);
            scriptProcessor.onaudioprocess = (e) => {
              if (sessionRef.current) {
                const pcmBlob = createBlobFromAudio(e.inputBuffer.getChannelData(0));
                sessionRef.current.sendRealtimeInput({ media: pcmBlob });
              }
            };
            source.connect(scriptProcessor);
            scriptProcessor.connect(audioContextRef.current!.destination);
          },
          onmessage: async (message: LiveServerMessage) => {
            if (message.serverContent?.outputTranscription) {
              currentAssistantSentenceRef.current += message.serverContent.outputTranscription.text;
              setTranscription(currentAssistantSentenceRef.current);
            }
            
            if (message.serverContent?.turnComplete) {
              // Reset temporary transcription reference for the next turn
              currentAssistantSentenceRef.current = '';
            }

            const base64Audio = message.serverContent?.modelTurn?.parts[0]?.inlineData?.data;
            if (base64Audio) {
              setAssistantState('speaking');
              const ctx = outputAudioContextRef.current!;
              nextStartTimeRef.current = Math.max(nextStartTimeRef.current, ctx.currentTime);
              const audioBuffer = await decodeAudioData(decodeBase64(base64Audio), ctx, 24000, 1);
              const source = ctx.createBufferSource();
              source.buffer = audioBuffer;
              source.connect(ctx.destination);
              source.onended = () => {
                sourcesRef.current.delete(source);
                if (sourcesRef.current.size === 0) {
                  setAssistantState('listening');
                }
              };
              source.start(nextStartTimeRef.current);
              nextStartTimeRef.current += audioBuffer.duration;
              sourcesRef.current.add(source);
            }

            if (message.serverContent?.interrupted) {
              sourcesRef.current.forEach(s => s.stop());
              sourcesRef.current.clear();
              nextStartTimeRef.current = 0;
              setAssistantState('listening');
            }
          },
          onerror: (e) => {
            console.error("Session Error:", e);
            stopSession();
          },
          onclose: () => {
            stopSession();
          }
        }
      });
      sessionRef.current = await sessionPromise;
    } catch (e) {
      alert('يجب تفعيل الميكروفون للبدء');
    }
  };

  return (
    <div className="h-screen w-full flex flex-col items-center justify-between pt-6 pb-12 px-6 bg-black text-white relative overflow-hidden">
      
      {/* Top Bar - Brand Name Only - Higher and Smaller */}
      <header className="w-full flex justify-center items-center z-10">
        <div className="opacity-60 select-none">
          <h1 className="text-lg font-bold tracking-[0.5em] uppercase">ROBO</h1>
        </div>
      </header>

      {/* Main Face Container */}
      <main className="flex-1 flex flex-col items-center justify-center w-full z-10">
        <RobotFace state={assistantState} />
        
        {/* Current transcription text - No history */}
        <div className={`mt-16 max-w-xl text-center transition-all duration-700 ${transcription ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'}`}>
          <p className="text-xl md:text-2xl font-light text-zinc-200 leading-relaxed italic">
            {transcription}
          </p>
        </div>
      </main>

      {/* Footer - Single Button */}
      <footer className="w-full flex flex-col items-center z-10">
        <button
          onClick={isSessionActive ? stopSession : startSession}
          className={`
            w-24 h-24 rounded-full flex items-center justify-center transition-all duration-500
            ${isSessionActive 
              ? 'bg-red-500 shadow-[0_0_40px_rgba(239,68,68,0.4)]' 
              : 'bg-white text-black shadow-lg shadow-white/10 active:scale-95'
            }
          `}
        >
          <i className={`fa-solid ${isSessionActive ? 'fa-stop' : 'fa-microphone'} text-3xl`}></i>
        </button>
        <p className="mt-8 text-[10px] uppercase tracking-[0.5em] text-zinc-600 font-bold">
          {isSessionActive ? 'Active' : 'Standby'}
        </p>
      </footer>
    </div>
  );
};

export default App;
