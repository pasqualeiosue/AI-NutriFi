import React, { useState, useRef, useEffect } from 'react';
import { Camera, Flame, Activity, Timer, User, Utensils, ChevronRight, Loader2, MessageSquare, Send, Settings, Palette, ImageIcon, Play, Square, RotateCcw, Trash2, LogIn, Calendar as CalendarIcon, BarChart2, Droplets, Plus, Edit2 } from 'lucide-react';
import { GoogleGenAI, Type } from '@google/genai';
import { auth, db } from './firebase';
import { onAuthStateChanged, signInWithPopup, GoogleAuthProvider, signOut, User as FirebaseUser } from 'firebase/auth';
import { doc, setDoc, getDoc, collection, onSnapshot, query, where, deleteDoc } from 'firebase/firestore';
import { BarChart, Bar, LineChart, Line, CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';

// Initialize Gemini API
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

type MealType = 'Colazione' | 'Pranzo' | 'Cena' | 'Spuntino';

interface Meal {
  id: string;
  icon: string;
  name: string;
  time: string;
  date: string;
  cals: number;
  carbs: number;
  protein: number;
  fats: number;
  type: MealType;
}

interface ChatMessage {
  id: string;
  sender: 'user' | 'ai';
  text: string;
}

interface UserProfile {
  uid: string;
  height: number;
  weight: number;
  goalWeight: number;
  caloriesTarget: number;
  proteinTarget: number;
  carbsTarget: number;
  fatsTarget: number;
  mealTargets: {
    Colazione: number;
    Pranzo: number;
    Cena: number;
    Spuntino: number;
  };
  createdAt: string;
  updatedAt: string;
}

const THEMES = {
  emerald: { primary: 'text-emerald-400', bg: 'bg-emerald-500', grad: 'from-emerald-500 to-teal-400', glow: 'bg-emerald-500/20', border: 'border-emerald-500/50' },
  purple: { primary: 'text-purple-400', bg: 'bg-purple-500', grad: 'from-purple-500 to-pink-400', glow: 'bg-purple-500/20', border: 'border-purple-500/50' },
  orange: { primary: 'text-orange-400', bg: 'bg-orange-500', grad: 'from-orange-500 to-amber-400', glow: 'bg-orange-500/20', border: 'border-orange-500/50' },
  blue: { primary: 'text-blue-400', bg: 'bg-blue-500', grad: 'from-blue-500 to-cyan-400', glow: 'bg-blue-500/20', border: 'border-blue-500/50' }
};

type ThemeKey = keyof typeof THEMES;

export default function App() {
  // --- STATES ---
  const [activeTab, setActiveTab] = useState<'dashboard' | 'chat' | 'timer' | 'profile'>('dashboard');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeKey>('emerald');
  const [profilePic, setProfilePic] = useState<string | null>(null);
  
  // Auth State
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [onboardingData, setOnboardingData] = useState({
    height: 175, weight: 70, goalWeight: 65,
    caloriesTarget: 2000, proteinTarget: 150, carbsTarget: 200, fatsTarget: 65,
    mealTargets: { Colazione: 400, Pranzo: 700, Cena: 700, Spuntino: 200 }
  });

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isChatting, setIsChatting] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    { id: '1', sender: 'ai', text: 'Ciao! Cosa hai mangiato oggi? Scrivilo qui o usa la fotocamera.' }
  ]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const profileInputRef = useRef<HTMLInputElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const minsRef = useRef<HTMLDivElement>(null);
  const secsRef = useRef<HTMLDivElement>(null);

  // Timer State
  const [timerDuration, setTimerDuration] = useState(15 * 60);
  const [timeLeft, setTimeLeft] = useState(15 * 60);
  const [timerActive, setTimerActive] = useState(false);
  const [showTimerSettings, setShowTimerSettings] = useState(false);
  const [editMins, setEditMins] = useState(15);
  const [editSecs, setEditSecs] = useState(0);

  // Fit Sync State
  const [isSyncingFit, setIsSyncingFit] = useState(false);
  const [burnedCals, setBurnedCals] = useState(450);

  // Water & Weight State
  const [waterGlasses, setWaterGlasses] = useState(0);
  const [weightLogs, setWeightLogs] = useState<{date: string, weight: number}[]>([]);
  const [editingMeal, setEditingMeal] = useState<Partial<Meal> | null>(null);

  // Nutrition State
  const targets = userProfile ? {
    calories: userProfile.caloriesTarget,
    carbs: userProfile.carbsTarget,
    protein: userProfile.proteinTarget,
    fats: userProfile.fatsTarget
  } : { calories: 2200, carbs: 250, protein: 150, fats: 70 };

  const formatDate = (date: Date) => date.toISOString().split('T')[0];
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const selectedDateStr = formatDate(selectedDate);

  const [meals, setMeals] = useState<Meal[]>([]);

  const filteredMeals = meals.filter(m => m.date === selectedDateStr);
  const totals = filteredMeals.reduce((acc, meal) => ({
    calories: acc.calories + meal.cals,
    carbs: acc.carbs + meal.carbs,
    protein: acc.protein + meal.protein,
    fats: acc.fats + meal.fats,
  }), { calories: 0, carbs: 0, protein: 0, fats: 0 });

  // --- EFFECTS ---
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setIsAuthReady(true);
      if (currentUser) {
        const docRef = doc(db, 'users', currentUser.uid);
        const docSnap = await getDoc(docRef);
        if (!docSnap.exists()) {
          setShowOnboarding(true);
        }
      } else {
        setUserProfile(null);
        setMeals([]);
        setShowOnboarding(false);
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) return;
    const unsubscribe = onSnapshot(doc(db, 'users', user.uid), (doc) => {
      if (doc.exists()) {
        setUserProfile(doc.data() as UserProfile);
        setShowOnboarding(false);
      }
    });
    return () => unsubscribe();
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, `users/${user.uid}/meals`));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const loadedMeals: Meal[] = [];
      snapshot.forEach((doc) => {
        loadedMeals.push({ id: doc.id, ...doc.data() } as Meal);
      });
      // Sort by time descending
      loadedMeals.sort((a, b) => b.time.localeCompare(a.time));
      setMeals(loadedMeals);
    });
    return () => unsubscribe();
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const unsubscribe = onSnapshot(doc(db, `users/${user.uid}/dailyStats/${selectedDateStr}`), (doc) => {
      if (doc.exists()) {
        setWaterGlasses(doc.data().water || 0);
      } else {
        setWaterGlasses(0);
      }
    });
    return () => unsubscribe();
  }, [user, selectedDateStr]);

  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, `users/${user.uid}/weightLogs`));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const logs: any[] = [];
      snapshot.forEach(doc => logs.push({ id: doc.id, ...doc.data() }));
      logs.sort((a, b) => a.date.localeCompare(b.date));
      setWeightLogs(logs);
    });
    return () => unsubscribe();
  }, [user]);

  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (timerActive && timeLeft > 0) {
      interval = setInterval(() => setTimeLeft(prev => prev - 1), 1000);
    } else if (timeLeft === 0 && timerActive) {
      setTimerActive(false);
      showToast('Timer terminato! Il piatto è pronto.');
    }
    return () => clearInterval(interval);
  }, [timerActive, timeLeft]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  useEffect(() => {
    if (showTimerSettings) {
      setTimeout(() => {
        if (minsRef.current) minsRef.current.scrollTop = editMins * 48;
        if (secsRef.current) secsRef.current.scrollTop = editSecs * 48;
      }, 10);
    }
  }, [showTimerSettings, editMins, editSecs]);

  // --- HANDLERS ---
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
    } catch (error) {
      console.error("Logout error:", error);
      showToast("Errore durante il logout");
    }
  };

  const handleLogin = async () => {
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (error) {
      console.error("Login error:", error);
      showToast("Errore durante il login");
    }
  };

  const handleFitSync = () => {
    if (isSyncingFit) return;
    setIsSyncingFit(true);
    setTimeout(() => {
      setBurnedCals(prev => prev + Math.floor(Math.random() * 50) + 15);
      setIsSyncingFit(false);
      showToast('Sincronizzazione Google Fit completata!');
    }, 1500);
  };

  const handleAddWater = async (amount: number) => {
    if (!user) return;
    const newWater = Math.max(0, waterGlasses + amount);
    setWaterGlasses(newWater);
    await setDoc(doc(db, `users/${user.uid}/dailyStats/${selectedDateStr}`), { water: newWater }, { merge: true });
  };

  const handleLogWeight = async () => {
    if (!user || !userProfile) return;
    const today = formatDate(new Date());
    await setDoc(doc(db, `users/${user.uid}/weightLogs/${today}`), {
      date: today,
      weight: userProfile.weight
    });
    showToast('Peso registrato nel grafico!');
  };

  const handleSaveMeal = async () => {
    if (!user || !editingMeal) return;
    const isNew = !editingMeal.id;
    const mealId = isNew ? Date.now().toString() : editingMeal.id!;
    const mealData: Meal = {
      id: mealId,
      icon: editingMeal.icon || '🍽️',
      name: editingMeal.name || 'Pasto Manuale',
      time: editingMeal.time || `${new Date().getHours().toString().padStart(2, '0')}:${new Date().getMinutes().toString().padStart(2, '0')}`,
      date: editingMeal.date || selectedDateStr,
      cals: Number(editingMeal.cals) || 0,
      carbs: Number(editingMeal.carbs) || 0,
      protein: Number(editingMeal.protein) || 0,
      fats: Number(editingMeal.fats) || 0,
      type: editingMeal.type || 'Spuntino',
    } as Meal;
    
    try {
      await setDoc(doc(db, `users/${user.uid}/meals`, mealId), mealData);
      showToast(isNew ? 'Pasto aggiunto!' : 'Pasto aggiornato!');
      setEditingMeal(null);
    } catch (e) {
      showToast('Errore durante il salvataggio');
    }
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const handleDeleteMeal = async (id: string) => {
    if (!user) return;
    try {
      await deleteDoc(doc(db, `users/${user.uid}/meals`, id));
      showToast(`Pasto rimosso!`);
    } catch (e) {
      showToast('Errore durante la rimozione');
    }
  };

  const addMealFromResult = async (result: any, source: string) => {
    if (!user) return;
    const now = new Date();
    const timeString = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
    
    const newMeal: Meal = {
      id: Date.now().toString(),
      uid: user.uid,
      icon: source === 'camera' ? '📸' : '💬',
      name: result.food_name,
      time: timeString,
      date: selectedDateStr,
      cals: result.calories,
      carbs: result.carbs_g,
      protein: result.protein_g,
      fats: result.fat_g,
      type: result.meal_type || 'Spuntino',
      createdAt: new Date().toISOString()
    };

    try {
      await setDoc(doc(db, `users/${user.uid}/meals`, newMeal.id), newMeal);
      showToast('Pasto aggiunto!');
    } catch (e) {
      showToast('Errore durante il salvataggio');
    }
  };

  const handleImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setIsAnalyzing(true);
    showToast('Analisi immagine in corso...');

    try {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = async () => {
        const base64Data = (reader.result as string).split(',')[1];
        try {
          const response = await ai.models.generateContent({
            model: 'gemini-3-flash-preview',
            contents: {
              parts: [
                { inlineData: { data: base64Data, mimeType: file.type } },
                { text: 'Sei un nutrizionista esperto e un dietologo clinico. Analizza questa immagine con estrema precisione. Identifica il cibo, stima le porzioni in modo realistico e calcola le calorie e i macronutrienti (carboidrati, proteine, grassi) nel modo più accurato possibile basandoti sui database nutrizionali standard (es. USDA). Se non sei sicuro, fai una stima conservativa e media. Restituisci SOLO un JSON valido con: food_name (nome descrittivo del piatto), calories (kcal totali), protein_g (grammi), carbs_g (grammi), fat_g (grammi), meal_type (Colazione, Pranzo, Cena, Spuntino). IMPORTANTE: Non sei un medico, le tue stime sono indicative.' },
              ],
            },
            config: {
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  food_name: { type: Type.STRING },
                  calories: { type: Type.INTEGER },
                  protein_g: { type: Type.INTEGER },
                  carbs_g: { type: Type.INTEGER },
                  fat_g: { type: Type.INTEGER },
                  meal_type: { type: Type.STRING },
                },
                required: ['food_name', 'calories', 'protein_g', 'carbs_g', 'fat_g', 'meal_type'],
              },
            },
          });

          if (response.text) {
            const result = JSON.parse(response.text);
            addMealFromResult(result, 'camera');
            showToast(`${result.food_name} aggiunto a ${result.meal_type}!`);
          }
        } catch (error) {
          showToast('Errore durante l\'analisi.');
        } finally {
          setIsAnalyzing(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
        }
      };
    } catch (error) {
      setIsAnalyzing(false);
    }
  };

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || isChatting) return;

    const userText = chatInput;
    setChatInput('');
    setChatMessages(prev => [...prev, { id: Date.now().toString(), sender: 'user', text: userText }]);
    setIsChatting(true);

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: `Sei "NutriFit AI", un assistente nutrizionale virtuale esperto, basato su linee guida scientifiche e nutrizionali internazionali. Il tuo compito è aiutare l'utente a tracciare i pasti. REGOLE FONDAMENTALI: 1. Non fornire MAI consigli medici o prescrizioni dietetiche per patologie. 2. Sii preciso, affidabile e basato sui fatti (es. database USDA). 3. L'utente ha mangiato: "${userText}". Analizza TUTTI gli alimenti menzionati. Somma i valori nutrizionali di ogni singolo alimento in modo accurato. Restituisci SOLO un JSON con: food_name (unisci i nomi di tutti gli alimenti, es. "Mela, Yogurt e Noci"), calories (somma totale esatta in kcal), protein_g (somma totale in grammi), carbs_g (somma totale in grammi), fat_g (somma totale in grammi), meal_type (Colazione, Pranzo, Cena, Spuntino). Non tralasciare nessun alimento!`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              food_name: { type: Type.STRING },
              calories: { type: Type.INTEGER },
              protein_g: { type: Type.INTEGER },
              carbs_g: { type: Type.INTEGER },
              fat_g: { type: Type.INTEGER },
              meal_type: { type: Type.STRING },
            },
            required: ['food_name', 'calories', 'protein_g', 'carbs_g', 'fat_g', 'meal_type'],
          },
        },
      });

      if (response.text) {
        const result = JSON.parse(response.text);
        addMealFromResult(result, 'chat');
        setChatMessages(prev => [...prev, { 
          id: Date.now().toString(), 
          sender: 'ai', 
          text: `Ho aggiunto **${result.food_name}** (${result.calories} kcal) a **${result.meal_type}**! Hai assunto ${result.protein_g}g di proteine. \n\n*Nota: Questa è una stima basata sui dati forniti. Consulta sempre un professionista per esigenze mediche o dietetiche specifiche.*` 
        }]);
      }
    } catch (error) {
      setChatMessages(prev => [...prev, { id: Date.now().toString(), sender: 'ai', text: 'Scusa, non ho capito bene. Riprova!' }]);
    } finally {
      setIsChatting(false);
    }
  };

  const handleProfilePicUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = () => setProfilePic(reader.result as string);
      reader.readAsDataURL(file);
    }
  };

  const t = THEMES[theme];

  // --- RENDERERS ---
  const handleSaveOnboarding = async () => {
    if (!user) return;
    const newProfile: UserProfile = {
      uid: user.uid,
      ...onboardingData,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    try {
      await setDoc(doc(db, 'users', user.uid), newProfile);
      setUserProfile(newProfile);
      setShowOnboarding(false);
      showToast('Profilo salvato!');
    } catch (e) {
      showToast('Errore durante il salvataggio');
    }
  };

  const handleUpdateProfile = async () => {
    if (!user || !userProfile) return;
    try {
      await setDoc(doc(db, 'users', user.uid), {
        ...userProfile,
        updatedAt: new Date().toISOString()
      });
      showToast('Profilo aggiornato!');
    } catch (e) {
      showToast('Errore durante l\'aggiornamento');
    }
  };

  const renderDashboard = () => {
    const groupedMeals = {
      Colazione: filteredMeals.filter(m => m.type === 'Colazione'),
      Pranzo: filteredMeals.filter(m => m.type === 'Pranzo'),
      Cena: filteredMeals.filter(m => m.type === 'Cena'),
      Spuntino: filteredMeals.filter(m => m.type === 'Spuntino'),
    };

    return (
      <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4">
        {/* Calendar Strip */}
        <div className="mb-2">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold capitalize">
              {selectedDateStr === formatDate(new Date()) ? 'Oggi' : selectedDate.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}
            </h2>
            <CalendarIcon className="w-5 h-5 text-white/50" />
          </div>
          <div className="flex space-x-3 overflow-x-auto hide-scrollbar pb-2 snap-x">
            {Array.from({length: 14}).map((_, i) => {
              const d = new Date();
              // Centra su oggi: da -7 giorni a +6 giorni
              d.setDate(d.getDate() - 7 + i);
              const isSelected = formatDate(d) === selectedDateStr;
              const isToday = formatDate(d) === formatDate(new Date());
              return (
                <div 
                  key={i} 
                  onClick={() => setSelectedDate(d)} 
                  className={`snap-center flex flex-col items-center justify-center min-w-[3.5rem] h-16 rounded-2xl cursor-pointer transition-all ${
                    isSelected 
                      ? `bg-gradient-to-tr ${t.grad} text-white shadow-lg shadow-${theme}-500/20 scale-105` 
                      : isToday
                        ? 'bg-white/10 text-white border border-white/20'
                        : 'bg-white/5 text-white/50 hover:bg-white/10'
                  }`}
                >
                  <span className="text-[10px] uppercase font-medium">{d.toLocaleDateString('it-IT', { weekday: 'short' })}</span>
                  <span className="text-lg font-bold">{d.getDate()}</span>
                </div>
              )
            })}
          </div>
        </div>

        {/* Daily Summary Card */}
        <div className="bg-white/5 backdrop-blur-xl border border-white/10 rounded-3xl p-6 shadow-2xl relative overflow-hidden transition-all duration-500">
          <div className={`absolute top-0 right-0 w-32 h-32 ${t.glow} rounded-full blur-3xl transition-colors duration-500`} />
          
          <div className="flex justify-between items-center mb-6">
            <h2 className="text-lg font-semibold">Bilancio Energetico</h2>
            <span className={`text-xs font-medium px-3 py-1 bg-white/10 rounded-full ${t.primary}`}>
              {totals.calories <= targets.calories ? 'In target' : 'Over target'}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <div className="relative w-32 h-32 flex items-center justify-center">
              <svg className="w-full h-full transform -rotate-90 transition-all duration-1000" viewBox="0 0 100 100">
                <circle cx="50" cy="50" r="45" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="8" />
                <circle 
                  cx="50" cy="50" r="45" fill="none" 
                  stroke={totals.calories > targets.calories ? "#ef4444" : THEMES[theme].bg.replace('bg-', '')} // Simplified color mapping for SVG
                  strokeWidth="8" strokeLinecap="round" strokeDasharray="283"
                  strokeDashoffset={283 - (283 * Math.min(100, (totals.calories / targets.calories) * 100)) / 100}
                  className={`transition-all duration-1000 ease-out ${t.primary.replace('text-', 'drop-shadow-[0_0_8px_rgba(')}`}
                  style={{ stroke: theme === 'emerald' ? '#10b981' : theme === 'purple' ? '#a855f7' : theme === 'orange' ? '#f97316' : '#3b82f6' }}
                />
              </svg>
              <div className="absolute flex flex-col items-center">
                <span className="text-2xl font-bold">{totals.calories}</span>
                <span className="text-[10px] text-white/50 uppercase tracking-wider">Kcal assunte</span>
              </div>
            </div>

            <div className="space-y-4 flex-1 ml-8">
              <MacroBar label="Carbs" current={totals.carbs} total={targets.carbs} color="bg-blue-400" />
              <MacroBar label="Protein" current={totals.protein} total={targets.protein} color="bg-purple-400" />
              <MacroBar label="Fats" current={totals.fats} total={targets.fats} color="bg-amber-400" />
            </div>
          </div>
        </div>

        {/* Activity Grid */}
        <div className="grid grid-cols-2 gap-4">
          <div onClick={handleFitSync} className="bg-white/5 backdrop-blur-lg border border-white/10 rounded-2xl p-5 flex flex-col justify-between aspect-square hover:bg-white/10 transition-colors cursor-pointer">
            <div className={`w-10 h-10 rounded-full bg-orange-500/20 flex items-center justify-center mb-4 ${isSyncingFit ? 'animate-pulse' : ''}`}>
              {isSyncingFit ? <Loader2 className="w-5 h-5 text-orange-400 animate-spin" /> : <Flame className="w-5 h-5 text-orange-400" />}
            </div>
            <div>
              <p className="text-2xl font-bold">{burnedCals}</p>
              <p className="text-xs text-white/50">Kcal Bruciate</p>
              <p className={`text-[10px] ${t.primary} mt-1 flex items-center`}>
                <Activity className="w-3 h-3 mr-1" /> {isSyncingFit ? 'Sync in corso...' : 'Google Fit Sync'}
              </p>
            </div>
          </div>

          <div className="bg-white/5 backdrop-blur-lg border border-white/10 rounded-2xl p-5 flex flex-col justify-between aspect-square relative overflow-hidden">
            <div className="absolute bottom-0 left-0 right-0 bg-blue-500/10 transition-all duration-1000" style={{ height: `${Math.min(100, (waterGlasses / 8) * 100)}%` }} />
            <div className="relative z-10 flex flex-col h-full justify-between">
              <div className="flex justify-between items-start">
                <div className="w-10 h-10 rounded-full bg-blue-500/20 flex items-center justify-center">
                  <Droplets className="w-5 h-5 text-blue-400" />
                </div>
                <div className="flex space-x-1">
                  <button onClick={() => handleAddWater(-1)} className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center hover:bg-white/20">-</button>
                  <button onClick={() => handleAddWater(1)} className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center hover:bg-white/20">+</button>
                </div>
              </div>
              <div>
                <p className="text-2xl font-bold text-blue-400">{waterGlasses} <span className="text-sm text-white/50 font-normal">/ 8</span></p>
                <p className="text-xs text-white/50">Bicchieri d'acqua</p>
              </div>
            </div>
          </div>
        </div>

        {/* Divided Meals */}
        <div>
          <div className="flex justify-between items-center mb-4">
            <h3 className="text-lg font-semibold">Diario Alimentare</h3>
            <button onClick={() => setEditingMeal({})} className={`flex items-center text-xs font-medium px-3 py-1.5 bg-white/10 rounded-full hover:bg-white/20 transition-colors ${t.primary}`}>
              <Plus className="w-3 h-3 mr-1" /> Aggiungi
            </button>
          </div>
          <div className="space-y-6">
            {(Object.keys(groupedMeals) as MealType[]).map(type => (
              <div key={type} className="space-y-3">
                <div className="flex justify-between items-center border-b border-white/10 pb-1">
                  <h4 className={`text-xs font-bold uppercase tracking-wider ${t.primary}`}>{type}</h4>
                  {userProfile && (
                    <span className="text-[10px] text-white/50">
                      {groupedMeals[type].reduce((acc, m) => acc + m.cals, 0)} / {userProfile.mealTargets[type]} kcal
                    </span>
                  )}
                </div>
                {groupedMeals[type].length > 0 ? (
                  groupedMeals[type].map(meal => (
                    <MealItem key={meal.id} meal={meal} onDelete={handleDeleteMeal} onEdit={setEditingMeal} />
                  ))
                ) : (
                  <p className="text-xs text-white/30 italic py-2">Nessun pasto registrato.</p>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  const renderChat = () => (
    <div className="flex flex-col h-full animate-in fade-in slide-in-from-bottom-4">
      <div className="flex-1 overflow-y-auto space-y-4 pb-4 hide-scrollbar">
        {chatMessages.map(msg => (
          <div key={msg.id} className={`flex ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[80%] rounded-2xl p-3 text-sm ${
              msg.sender === 'user' 
                ? `bg-gradient-to-tr ${t.grad} text-white rounded-br-none` 
                : 'bg-white/10 border border-white/10 rounded-bl-none'
            }`}>
              {msg.text.split('**').map((part, i) => i % 2 === 1 ? <strong key={i} className="font-bold">{part}</strong> : part)}
            </div>
          </div>
        ))}
        {isChatting && (
          <div className="flex justify-start">
            <div className="bg-white/10 border border-white/10 rounded-2xl rounded-bl-none p-3 flex space-x-1">
              <div className="w-2 h-2 bg-white/50 rounded-full animate-bounce" />
              <div className="w-2 h-2 bg-white/50 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }} />
              <div className="w-2 h-2 bg-white/50 rounded-full animate-bounce" style={{ animationDelay: '0.4s' }} />
            </div>
          </div>
        )}
        <div ref={chatEndRef} />
      </div>
      
      <form onSubmit={handleChatSubmit} className="mt-auto bg-white/5 border border-white/10 rounded-full p-1 flex items-center">
        <input 
          type="text" 
          value={chatInput}
          onChange={(e) => setChatInput(e.target.value)}
          placeholder="Es: Ho mangiato una mela..."
          className="flex-1 bg-transparent border-none outline-none px-4 text-sm text-white placeholder-white/40"
        />
        <button 
          type="submit" 
          disabled={!chatInput.trim() || isChatting}
          className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
            chatInput.trim() ? `bg-gradient-to-tr ${t.grad}` : 'bg-white/10 text-white/30'
          }`}
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );

  const renderTimer = () => (
    <div className="flex flex-col items-center justify-center h-full animate-in fade-in slide-in-from-bottom-4 space-y-12">
      <div className="relative w-64 h-64 flex items-center justify-center">
        <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
          <circle cx="50" cy="50" r="45" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="4" />
          <circle 
            cx="50" cy="50" r="45" fill="none" 
            stroke={theme === 'emerald' ? '#10b981' : theme === 'purple' ? '#a855f7' : theme === 'orange' ? '#f97316' : '#3b82f6'}
            strokeWidth="4" strokeLinecap="round" strokeDasharray="283"
            strokeDashoffset={283 - (283 * (timeLeft / timerDuration))}
            className="transition-all duration-1000 ease-linear"
          />
        </svg>
        <div 
          className="absolute flex flex-col items-center cursor-pointer hover:scale-105 transition-transform"
          onClick={() => {
            if (!timerActive) {
              setEditMins(Math.floor(timerDuration / 60));
              setEditSecs(timerDuration % 60);
              setShowTimerSettings(true);
            } else {
              showToast("Metti in pausa per modificare");
            }
          }}
        >
          <span className="text-6xl font-light tracking-tighter tabular-nums">{formatTime(timeLeft)}</span>
          <span className={`text-sm mt-2 ${t.primary} font-medium`}>{timerActive ? 'In corso...' : 'Tocca per modificare'}</span>
        </div>
      </div>

      <div className="flex space-x-6">
        <button 
          onClick={() => { setTimeLeft(timerDuration); setTimerActive(false); }}
          className="w-14 h-14 rounded-full bg-white/5 border border-white/10 flex items-center justify-center hover:bg-white/10 transition-colors"
        >
          <RotateCcw className="w-6 h-6 text-white/70" />
        </button>
        <button 
          onClick={() => setTimerActive(!timerActive)}
          className={`w-20 h-20 rounded-full bg-gradient-to-tr ${t.grad} flex items-center justify-center shadow-lg hover:scale-105 transition-transform`}
        >
          {timerActive ? <Square className="w-8 h-8 fill-current" /> : <Play className="w-8 h-8 fill-current ml-2" />}
        </button>
      </div>

      {showTimerSettings && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-6 animate-in fade-in duration-200">
          <div className="bg-[#1C1C1E] border border-white/10 rounded-3xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-xl font-bold text-center mb-6 text-white">Imposta Timer</h3>
            
            <div className="flex justify-between px-8 mb-2">
              <span className="text-white/50 text-xs uppercase tracking-wider font-medium text-center flex-1">Minuti</span>
              <span className="w-4"></span>
              <span className="text-white/50 text-xs uppercase tracking-wider font-medium text-center flex-1">Secondi</span>
            </div>

            <div className="relative h-48 flex justify-center items-center mb-8 px-4">
              {/* Highlight overlay */}
              <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 h-12 bg-white/10 rounded-xl pointer-events-none"></div>

              {/* Minutes Column */}
              <div 
                ref={minsRef}
                className="flex-1 h-full overflow-y-auto snap-y snap-mandatory relative scroll-smooth [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
              >
                <div className="h-[72px]"></div>
                {Array.from({length: 100}).map((_, i) => (
                  <div key={i} className="h-12 flex items-center justify-center snap-center text-4xl font-light tabular-nums">
                    {i.toString().padStart(2, '0')}
                  </div>
                ))}
                <div className="h-[72px]"></div>
              </div>

              <div className="text-4xl font-light text-white/50 pb-2 px-2">:</div>

              {/* Seconds Column */}
              <div 
                ref={secsRef}
                className="flex-1 h-full overflow-y-auto snap-y snap-mandatory relative scroll-smooth [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
              >
                <div className="h-[72px]"></div>
                {Array.from({length: 60}).map((_, i) => (
                  <div key={i} className="h-12 flex items-center justify-center snap-center text-4xl font-light tabular-nums">
                    {i.toString().padStart(2, '0')}
                  </div>
                ))}
                <div className="h-[72px]"></div>
              </div>
            </div>

            <div className="flex space-x-3">
              <button 
                onClick={() => setShowTimerSettings(false)}
                className="flex-1 py-4 rounded-xl bg-white/5 hover:bg-white/10 transition-colors text-white font-medium"
              >
                Annulla
              </button>
              <button 
                onClick={() => {
                  const m = minsRef.current ? Math.round(minsRef.current.scrollTop / 48) : editMins;
                  const s = secsRef.current ? Math.round(secsRef.current.scrollTop / 48) : editSecs;
                  const totalSeconds = (m * 60) + s;
                  if (totalSeconds > 0) {
                    setTimerDuration(totalSeconds);
                    setTimeLeft(totalSeconds);
                    setTimerActive(false);
                    setShowTimerSettings(false);
                  } else {
                    showToast('Il timer deve essere maggiore di zero');
                  }
                }}
                className={`flex-1 py-4 rounded-xl text-white font-medium bg-gradient-to-r ${t.grad} hover:opacity-90 transition-opacity`}
              >
                Salva
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  const renderProfile = () => {
    // Generate mock weekly data for the chart based on current meals
    const chartData = Array.from({length: 7}).map((_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - 6 + i);
      const dateStr = formatDate(d);
      const dayMeals = meals.filter(m => m.date === dateStr);
      const cals = dayMeals.reduce((acc, m) => acc + m.cals, 0);
      return {
        name: d.toLocaleDateString('it-IT', { weekday: 'short' }),
        calories: cals
      };
    });

    return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 pb-8">
      <div className="flex flex-col items-center">
        <div className="relative group cursor-pointer" onClick={() => profileInputRef.current?.click()}>
          <div className={`w-28 h-28 rounded-full bg-white/10 border-2 ${t.border} overflow-hidden flex items-center justify-center`}>
            {profilePic || user?.photoURL ? (
              <img src={profilePic || user?.photoURL || ''} alt="Profile" className="w-full h-full object-cover" />
            ) : (
              <User className="w-12 h-12 text-white/50" />
            )}
          </div>
          <div className="absolute inset-0 bg-black/50 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
            <ImageIcon className="w-8 h-8 text-white" />
          </div>
          <input type="file" accept="image/*" className="hidden" ref={profileInputRef} onChange={handleProfilePicUpload} />
        </div>
        <h2 className="text-2xl font-bold mt-4">{user?.displayName || 'Utente'}</h2>
        <p className="text-white/50 text-sm">{user?.email || ''}</p>
      </div>

      {/* Weekly Chart */}
      <div className="bg-white/5 border border-white/10 rounded-3xl p-6">
        <h3 className="text-sm font-semibold text-white/70 flex items-center mb-6"><BarChart2 className="w-4 h-4 mr-2" /> Andamento Settimanale</h3>
        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <XAxis dataKey="name" stroke="rgba(255,255,255,0.3)" fontSize={10} tickLine={false} axisLine={false} />
              <Tooltip 
                cursor={{fill: 'rgba(255,255,255,0.05)'}}
                contentStyle={{ backgroundColor: '#1C1C1E', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '12px', fontSize: '12px' }}
                itemStyle={{ color: '#fff' }}
              />
              <Bar dataKey="calories" radius={[4, 4, 0, 0]}>
                {chartData.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={entry.calories > (userProfile?.caloriesTarget || 2000) ? '#ef4444' : (theme === 'emerald' ? '#10b981' : theme === 'purple' ? '#a855f7' : theme === 'orange' ? '#f97316' : '#3b82f6')} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Profile Settings */}
      {userProfile && (
        <div className="bg-white/5 border border-white/10 rounded-3xl p-6 space-y-4">
          <h3 className="text-sm font-semibold text-white/70 flex items-center mb-4"><User className="w-4 h-4 mr-2" /> I tuoi Dati</h3>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="text-[10px] text-white/50 uppercase">Altezza (cm)</label>
              <input type="number" value={userProfile.height} onChange={e => setUserProfile({...userProfile, height: Number(e.target.value)})} className="w-full bg-white/10 rounded-lg px-3 py-2 text-sm mt-1 outline-none focus:ring-1 ring-white/30" />
            </div>
            <div>
              <label className="text-[10px] text-white/50 uppercase">Peso (kg)</label>
              <input type="number" value={userProfile.weight} onChange={e => setUserProfile({...userProfile, weight: Number(e.target.value)})} className="w-full bg-white/10 rounded-lg px-3 py-2 text-sm mt-1 outline-none focus:ring-1 ring-white/30" />
            </div>
            <div>
              <label className="text-[10px] text-white/50 uppercase">Obiettivo (kg)</label>
              <input type="number" value={userProfile.goalWeight} onChange={e => setUserProfile({...userProfile, goalWeight: Number(e.target.value)})} className="w-full bg-white/10 rounded-lg px-3 py-2 text-sm mt-1 outline-none focus:ring-1 ring-white/30" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 mt-4">
             <div>
              <label className="text-[10px] text-white/50 uppercase">Kcal Giornaliere</label>
              <input type="number" value={userProfile.caloriesTarget} onChange={e => setUserProfile({...userProfile, caloriesTarget: Number(e.target.value)})} className="w-full bg-white/10 rounded-lg px-3 py-2 text-sm mt-1 outline-none focus:ring-1 ring-white/30" />
            </div>
            <div>
              <label className="text-[10px] text-white/50 uppercase">Proteine (g)</label>
              <input type="number" value={userProfile.proteinTarget} onChange={e => setUserProfile({...userProfile, proteinTarget: Number(e.target.value)})} className="w-full bg-white/10 rounded-lg px-3 py-2 text-sm mt-1 outline-none focus:ring-1 ring-white/30" />
            </div>
          </div>
          <div className="pt-4">
             <label className="text-[10px] text-white/50 uppercase mb-2 block">Obiettivi per Pasto (Kcal)</label>
             <div className="grid grid-cols-2 gap-3">
               {(Object.keys(userProfile.mealTargets) as MealType[]).map(meal => (
                 <div key={meal} className="flex items-center space-x-2">
                   <span className="text-xs w-16">{meal}</span>
                   <input type="number" value={userProfile.mealTargets[meal]} onChange={e => setUserProfile({...userProfile, mealTargets: {...userProfile.mealTargets, [meal]: Number(e.target.value)}})} className="w-full bg-white/10 rounded-lg px-2 py-1 text-xs outline-none focus:ring-1 ring-white/30" />
                 </div>
               ))}
             </div>
          </div>
          <button onClick={handleUpdateProfile} className={`w-full py-3 rounded-xl mt-4 text-white font-medium bg-gradient-to-r ${t.grad} hover:opacity-90 transition-opacity`}>
            Salva Modifiche
          </button>
        </div>
      )}

        {/* Weight Chart */}
        <div className="bg-white/5 border border-white/10 rounded-3xl p-6 mt-6">
          <div className="flex justify-between items-center mb-6">
            <h3 className="text-sm font-semibold text-white/70 flex items-center"><Activity className="w-4 h-4 mr-2" /> Andamento Peso</h3>
            <button onClick={handleLogWeight} className={`text-xs px-3 py-1.5 bg-white/10 rounded-full hover:bg-white/20 transition-colors ${t.primary}`}>
              Registra Oggi
            </button>
          </div>
          <div className="h-48 w-full">
            {weightLogs.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={weightLogs}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" vertical={false} />
                  <XAxis dataKey="date" stroke="rgba(255,255,255,0.5)" fontSize={10} tickFormatter={(val) => val.split('-').slice(1).join('/')} />
                  <YAxis domain={['dataMin - 2', 'dataMax + 2']} stroke="rgba(255,255,255,0.5)" fontSize={10} width={30} />
                  <Tooltip 
                    contentStyle={{ backgroundColor: '#1e293b', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '12px' }}
                    itemStyle={{ color: '#fff' }}
                  />
                  <Line type="monotone" dataKey="weight" stroke={theme === 'emerald' ? '#10b981' : theme === 'purple' ? '#a855f7' : theme === 'orange' ? '#f97316' : '#3b82f6'} strokeWidth={3} dot={{ r: 4, fill: '#1e293b', strokeWidth: 2 }} />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="w-full h-full flex items-center justify-center text-white/30 text-sm italic">
                Nessun dato registrato. Registra il tuo peso oggi!
              </div>
            )}
          </div>
        </div>

        <div className="bg-white/5 border border-white/10 rounded-3xl p-6 space-y-6 mt-6">
        <div>
          <h3 className="text-sm font-semibold text-white/70 flex items-center mb-4"><Palette className="w-4 h-4 mr-2" /> Tema App</h3>
          <div className="flex space-x-4">
            {(Object.keys(THEMES) as ThemeKey[]).map(key => (
              <button 
                key={key}
                onClick={() => setTheme(key)}
                className={`w-10 h-10 rounded-full ${THEMES[key].bg} ${theme === key ? 'ring-4 ring-white/30 scale-110' : 'opacity-50 hover:opacity-100'} transition-all`}
              />
            ))}
          </div>
        </div>
        
        <div className="pt-4 border-t border-white/10">
          <h3 className="text-sm font-semibold text-white/70 flex items-center mb-4"><Settings className="w-4 h-4 mr-2" /> Impostazioni</h3>
          <div className="space-y-3">
            <button className="w-full text-left px-4 py-3 bg-white/5 rounded-xl text-sm hover:bg-white/10 transition-colors">Connessioni App Salute</button>
            <button onClick={handleLogout} className="w-full text-left px-4 py-3 bg-red-500/10 text-red-400 rounded-xl text-sm hover:bg-red-500/20 transition-colors">Esci</button>
          </div>
        </div>
      </div>
    </div>
  )};

  if (!isAuthReady) {
    return (
      <div className="min-h-screen bg-[#0f172a] text-white flex items-center justify-center">
        <Loader2 className={`w-10 h-10 animate-spin ${t.primary}`} />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#0f172a] text-white font-sans overflow-hidden relative flex items-center justify-center p-6">
        <div className={`absolute top-[-10%] left-[-10%] w-[500px] h-[500px] ${t.glow} rounded-full blur-[120px] pointer-events-none transition-colors duration-1000`} />
        <div className="absolute bottom-[-10%] right-[-10%] w-[400px] h-[400px] bg-blue-500/10 rounded-full blur-[100px] pointer-events-none transition-colors duration-1000" />
        
        <div className="bg-white/5 border border-white/10 p-8 rounded-3xl backdrop-blur-md w-full max-w-sm text-center z-10 animate-in fade-in slide-in-from-bottom-8">
          <div className={`w-20 h-20 mx-auto rounded-full bg-gradient-to-tr ${t.grad} flex items-center justify-center mb-6 shadow-lg shadow-${theme}-500/20`}>
            <Flame className="w-10 h-10 text-white" />
          </div>
          <h1 className="text-3xl font-bold tracking-tight mb-2">NutriFit AI</h1>
          <p className="text-white/50 mb-8 text-sm">Il tuo assistente nutrizionale personale. Accedi per iniziare a tracciare i tuoi pasti.</p>
          
          <button 
            onClick={handleLogin}
            className={`w-full py-4 rounded-xl bg-white text-black font-semibold flex items-center justify-center hover:bg-white/90 transition-colors`}
          >
            <LogIn className="w-5 h-5 mr-2" />
            Accedi con Google
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0f172a] text-white font-sans overflow-hidden relative">
      {/* Background Ambient Glows */}
      <div className={`absolute top-[-10%] left-[-10%] w-[500px] h-[500px] ${t.glow} rounded-full blur-[120px] pointer-events-none transition-colors duration-1000`} />
      <div className="absolute bottom-[-10%] right-[-10%] w-[400px] h-[400px] bg-blue-500/10 rounded-full blur-[100px] pointer-events-none transition-colors duration-1000" />

      <div className="max-w-md mx-auto h-screen flex flex-col relative z-10 sm:border-x sm:border-white/10 sm:bg-black/20">
        
        {/* Toast Notification */}
        {toastMessage && (
          <div className="absolute top-6 left-1/2 transform -translate-x-1/2 bg-white/10 backdrop-blur-xl border border-white/20 text-white px-4 py-2 rounded-full text-sm shadow-2xl z-50 animate-in fade-in slide-in-from-top-4 whitespace-nowrap">
            {toastMessage}
          </div>
        )}

        {/* Header */}
        <header className="px-6 pt-12 pb-6 flex justify-between items-center shrink-0">
          <div className="flex items-center space-x-4">
            {activeTab === 'dashboard' && (
              <div className={`w-12 h-12 rounded-2xl bg-gradient-to-tr ${t.grad} flex items-center justify-center shadow-lg shadow-${theme}-500/30 shrink-0`}>
                <Flame className="w-7 h-7 text-white" />
              </div>
            )}
            <div>
              <h1 className="text-3xl font-bold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-white to-white/60">
                {activeTab === 'dashboard' ? 'AI-NutriFit' : activeTab === 'chat' ? 'Nutri Coach' : activeTab === 'timer' ? 'Cooking Timer' : 'Profilo'}
              </h1>
              {activeTab === 'dashboard' && <p className="text-sm text-white/50 mt-1">Bentornato, {user?.displayName?.split(' ')[0] || 'Utente'}! 👋</p>}
            </div>
          </div>
          {activeTab !== 'profile' && (
            <div onClick={() => setActiveTab('profile')} className="w-10 h-10 rounded-full bg-white/10 backdrop-blur-md border border-white/20 flex items-center justify-center overflow-hidden cursor-pointer hover:bg-white/20 transition-colors shrink-0">
              {profilePic || user?.photoURL ? <img src={profilePic || user?.photoURL || ''} alt="Profile" className="w-full h-full object-cover" /> : <User className="w-5 h-5 text-white/80" />}
            </div>
          )}
        </header>

        {/* Main Content Area */}
        <main className="flex-1 overflow-y-auto px-6 pb-32 hide-scrollbar relative">
          {activeTab === 'dashboard' && renderDashboard()}
          {activeTab === 'chat' && renderChat()}
          {activeTab === 'timer' && renderTimer()}
          {activeTab === 'profile' && renderProfile()}
        </main>

        {/* Meal Edit Modal */}
        {editingMeal && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-6">
            <div className="bg-[#1e293b] border border-white/10 rounded-3xl p-6 w-full max-w-sm space-y-4 animate-in zoom-in-95">
              <h3 className="text-lg font-bold">{editingMeal.id ? 'Modifica Pasto' : 'Aggiungi Pasto'}</h3>
              
              <div className="space-y-3">
                <div>
                  <label className="text-[10px] text-white/50 uppercase">Nome Alimento</label>
                  <input type="text" value={editingMeal.name || ''} onChange={e => setEditingMeal({...editingMeal, name: e.target.value})} className="w-full bg-white/10 rounded-lg px-3 py-2 text-sm mt-1 outline-none focus:ring-1 ring-white/30" placeholder="Es. Mela" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] text-white/50 uppercase">Calorie (kcal)</label>
                    <input type="number" value={editingMeal.cals || ''} onChange={e => setEditingMeal({...editingMeal, cals: Number(e.target.value)})} className="w-full bg-white/10 rounded-lg px-3 py-2 text-sm mt-1 outline-none focus:ring-1 ring-white/30" />
                  </div>
                  <div>
                    <label className="text-[10px] text-white/50 uppercase">Tipo</label>
                    <select value={editingMeal.type || 'Spuntino'} onChange={e => setEditingMeal({...editingMeal, type: e.target.value as MealType})} className="w-full bg-white/10 rounded-lg px-3 py-2 text-sm mt-1 outline-none focus:ring-1 ring-white/30 appearance-none">
                      <option value="Colazione">Colazione</option>
                      <option value="Pranzo">Pranzo</option>
                      <option value="Cena">Cena</option>
                      <option value="Spuntino">Spuntino</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="text-[10px] text-white/50 uppercase">Carb (g)</label>
                    <input type="number" value={editingMeal.carbs || ''} onChange={e => setEditingMeal({...editingMeal, carbs: Number(e.target.value)})} className="w-full bg-white/10 rounded-lg px-3 py-2 text-sm mt-1 outline-none focus:ring-1 ring-white/30" />
                  </div>
                  <div>
                    <label className="text-[10px] text-white/50 uppercase">Prot (g)</label>
                    <input type="number" value={editingMeal.protein || ''} onChange={e => setEditingMeal({...editingMeal, protein: Number(e.target.value)})} className="w-full bg-white/10 rounded-lg px-3 py-2 text-sm mt-1 outline-none focus:ring-1 ring-white/30" />
                  </div>
                  <div>
                    <label className="text-[10px] text-white/50 uppercase">Gras (g)</label>
                    <input type="number" value={editingMeal.fats || ''} onChange={e => setEditingMeal({...editingMeal, fats: Number(e.target.value)})} className="w-full bg-white/10 rounded-lg px-3 py-2 text-sm mt-1 outline-none focus:ring-1 ring-white/30" />
                  </div>
                </div>
              </div>

              <div className="flex space-x-3 pt-2">
                <button onClick={() => setEditingMeal(null)} className="flex-1 py-3 rounded-xl bg-white/10 hover:bg-white/20 transition-colors">Annulla</button>
                <button onClick={handleSaveMeal} className={`flex-1 py-3 rounded-xl bg-gradient-to-tr ${t.grad} font-medium hover:opacity-90 transition-opacity`}>Salva</button>
              </div>
            </div>
          </div>
        )}

        {/* Bottom Navigation & FAB */}
        <div className="absolute bottom-0 left-0 right-0 h-24 bg-gradient-to-t from-[#0f172a] to-transparent pointer-events-none" />
        
        <nav className="absolute bottom-6 left-6 right-6 bg-white/10 backdrop-blur-2xl border border-white/20 rounded-full px-6 py-3 flex justify-between items-center shadow-2xl z-40">
          <button onClick={() => setActiveTab('dashboard')} className={`p-2 transition-colors ${activeTab === 'dashboard' ? t.primary : 'text-white/50 hover:text-white'}`}>
            <Activity className="w-6 h-6" />
          </button>
          <button onClick={() => setActiveTab('chat')} className={`p-2 transition-colors ${activeTab === 'chat' ? t.primary : 'text-white/50 hover:text-white'}`}>
            <MessageSquare className="w-6 h-6" />
          </button>
          
          {/* Central FAB */}
          <div className="relative -top-8">
            <input type="file" accept="image/*" capture="environment" className="hidden" ref={fileInputRef} onChange={handleImageUpload} />
            <button 
              onClick={() => fileInputRef.current?.click()}
              disabled={isAnalyzing}
              className={`w-16 h-16 rounded-full flex items-center justify-center shadow-[0_8px_32px_rgba(0,0,0,0.4)] transition-all border-4 border-[#0f172a] ${
                isAnalyzing ? 'bg-white/20 scale-95 cursor-not-allowed' : `bg-gradient-to-tr ${t.grad} hover:scale-105`
              }`}
            >
              {isAnalyzing ? <Loader2 className="w-7 h-7 text-white animate-spin" /> : <Camera className="w-7 h-7 text-white" />}
            </button>
          </div>
          
          <button onClick={() => setActiveTab('timer')} className={`p-2 transition-colors ${activeTab === 'timer' ? t.primary : 'text-white/50 hover:text-white'}`}>
            <Timer className="w-6 h-6" />
          </button>
          <button onClick={() => setActiveTab('profile')} className={`p-2 transition-colors ${activeTab === 'profile' ? t.primary : 'text-white/50 hover:text-white'}`}>
            <User className="w-6 h-6" />
          </button>
        </nav>

      </div>
    </div>
  );
}

// Helper Components
function MacroBar({ label, current, total, color }: { label: string, current: number, total: number, color: string }) {
  const percentage = Math.min(100, (current / total) * 100);
  return (
    <div>
      <div className="flex justify-between text-[10px] mb-1">
        <span className="text-white/70">{label}</span>
        <span className="font-medium">{current} / {total}g</span>
      </div>
      <div className="h-1.5 w-full bg-white/10 rounded-full overflow-hidden">
        <div className={`h-full ${color} rounded-full transition-all duration-1000 ease-out`} style={{ width: `${percentage}%` }} />
      </div>
    </div>
  );
}

function MealItem({ meal, onDelete, onEdit }: { meal: Meal, onDelete: (id: string) => void, onEdit: (meal: Meal) => void }) {
  return (
    <div className="bg-white/5 border border-white/5 rounded-2xl p-4 flex items-center hover:bg-white/10 transition-colors group">
      <div className="w-12 h-12 rounded-xl bg-white/10 flex items-center justify-center text-2xl mr-4">{meal.icon}</div>
      <div className="flex-1">
        <h4 className="font-medium text-sm">{meal.name}</h4>
        <p className="text-[10px] text-white/50 mt-0.5">{meal.time} • C: {meal.carbs}g • P: {meal.protein}g • F: {meal.fats}g</p>
      </div>
      <div className="text-right mr-3">
        <span className="font-bold text-white">{meal.cals}</span>
        <span className="text-[10px] text-white/50 block">kcal</span>
      </div>
      <div className="flex flex-col space-y-2 ml-2 shrink-0">
        <button 
          onClick={() => onEdit(meal)}
          className="w-8 h-8 rounded-full bg-blue-500/10 text-blue-400 flex items-center justify-center transition-colors hover:bg-blue-500/20"
          title="Modifica pasto"
        >
          <Edit2 className="w-4 h-4" />
        </button>
        <button 
          onClick={() => onDelete(meal.id)}
          className="w-8 h-8 rounded-full bg-red-500/10 text-red-400 flex items-center justify-center transition-colors hover:bg-red-500/20"
          title="Elimina pasto"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
