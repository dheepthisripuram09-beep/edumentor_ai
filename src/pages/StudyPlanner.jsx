import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Calendar as CalendarIcon, Clock, BookOpen, Plus, Trash2, CalendarCheck, Loader2, Layers, Sparkles } from 'lucide-react';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { generateStudySubTopics } from '../services/geminiService';

const formatDuration = (totalMinutes) => {
  const mins = Math.max(1, Math.round(totalMinutes));
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs} hr ${rem} min` : `${hrs} hr${hrs > 1 ? 's' : ''}`;
};

const StudyPlanner = () => {
  const [examDate, setExamDate] = useState('');
  const [hoursPerDay, setHoursPerDay] = useState(2);
  const [subjects, setSubjects] = useState([
    { id: 1, name: '', subTopicsText: '', priority: 'Medium' }
  ]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [plannerError, setPlannerError] = useState('');
  
  const [plans, setPlans] = useLocalStorage('edumentor_study_plans', []);
  const [currentPlan, setCurrentPlan] = useState(null);

  const handleAddSubject = () => {
    setSubjects([...subjects, { id: Date.now(), name: '', subTopicsText: '', priority: 'Medium' }]);
  };

  const handleRemoveSubject = (id) => {
    setSubjects(subjects.filter(s => s.id !== id));
  };

  const handleSubjectChange = (id, field, value) => {
    setSubjects(subjects.map(s => 
      s.id === id ? { ...s, [field]: value } : s
    ));
  };

  const generatePlan = async (e) => {
    e.preventDefault();
    setPlannerError('');
    
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const target = new Date(examDate);
    target.setHours(0, 0, 0, 0);
    const daysUntil = Math.ceil((target - today) / (1000 * 60 * 60 * 24));
    
    if (!examDate || daysUntil <= 0) {
      setPlannerError("Target exam date must be in the future.");
      return;
    }

    const numericHours = Math.max(0.5, Math.min(24, Number(hoursPerDay) || 2));
    const validSubjects = subjects.filter(s => s.name.trim() !== '');
    if (validSubjects.length === 0) return;

    setIsGenerating(true);

    try {
      const priorityWeights = { High: 3, Medium: 2, Low: 1 };
      const totalWeight = validSubjects.reduce((sum, sub) => sum + priorityWeights[sub.priority], 0);
      const totalDailyMinutes = Math.round(numericHours * 60);

      let runningMinutes = 0;
      const baseSubjects = validSubjects.map((sub, idx) => {
        let dailyMinutes;
        if (idx === validSubjects.length - 1) {
          dailyMinutes = Math.max(5, totalDailyMinutes - runningMinutes);
        } else {
          dailyMinutes = Math.max(
            5,
            Math.round((priorityWeights[sub.priority] / totalWeight) * totalDailyMinutes)
          );
          runningMinutes += dailyMinutes;
        }
        const customSubTopics = (sub.subTopicsText || '')
          .split(',')
          .map(t => t.trim())
          .filter(Boolean);

        return {
          ...sub,
          name: sub.name.trim(),
          dailyMinutes,
          dailyHours: (dailyMinutes / 60).toFixed(1),
          totalMinutes: dailyMinutes * daysUntil,
          customSubTopics,
        };
      });

      const failedTopics = [];
      const enrichedSubjects = await Promise.all(
        baseSubjects.map(async (sub) => {
          try {
            const subTopics = await generateStudySubTopics({
              topicName: sub.name,
              dailyMinutes: sub.dailyMinutes,
              daysUntil,
              priority: sub.priority,
              customSubTopics: sub.customSubTopics,
            });
            return {
              ...sub,
              subTopics: subTopics.map((st) => ({
                ...st,
                totalMinutes: st.minutesPerDay * daysUntil,
              })),
            };
          } catch (err) {
            failedTopics.push(sub.name);
            const fallbackNames =
              sub.customSubTopics.length > 0 ? sub.customSubTopics : [];
            const evenMins =
              fallbackNames.length > 0
                ? Math.max(1, Math.round(sub.dailyMinutes / fallbackNames.length))
                : 0;
            return {
              ...sub,
              subTopics: fallbackNames.map((name) => ({
                name,
                minutesPerDay: evenMins,
                totalMinutes: evenMins * daysUntil,
                focus: 'Custom sub-topic',
              })),
            };
          }
        })
      );

      if (failedTopics.length > 0) {
        setPlannerError(
          `AI could not generate sub-topics for: ${failedTopics.join(', ')}. Main topic times are shown.`
        );
      }

      const newPlan = {
        id: Date.now(),
        examDate,
        daysUntil,
        hoursPerDay: numericHours,
        totalDailyMinutes,
        subjects: enrichedSubjects,
        createdAt: new Date().toISOString()
      };

      setCurrentPlan(newPlan);
      setPlans(prev => [newPlan, ...prev]);
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-slate-900 dark:text-white flex items-center mb-2">
          <CalendarIcon className="mr-3 h-8 w-8 text-primary-500" />
          Study Planner
        </h1>
        <p className="text-slate-500 dark:text-slate-400">Break your main topics into sub-topics with exact daily and total study time.</p>
      </div>

      <div className="grid md:grid-cols-12 gap-8">
        {/* Planner Form */}
        <div className="md:col-span-5">
          <motion.div 
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            className="glass-panel p-6 rounded-2xl"
          >
            <h2 className="text-xl font-semibold text-slate-900 dark:text-white mb-6">Create New Plan</h2>
            
            <form onSubmit={generatePlan} className="space-y-6">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2 flex items-center">
                  <CalendarCheck className="w-4 h-4 mr-2" /> Target Exam Date
                </label>
                <input
                  type="date"
                  value={examDate}
                  onChange={(e) => setExamDate(e.target.value)}
                  className="w-full px-4 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:ring-2 focus:ring-primary-500 focus:outline-none dark:text-white"
                  disabled={isGenerating}
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2 flex items-center">
                  <Clock className="w-4 h-4 mr-2" /> Hours available per day
                </label>
                <input
                  type="number"
                  min="0.5"
                  max="24"
                  step="0.5"
                  value={hoursPerDay}
                  onChange={(e) => setHoursPerDay(e.target.value)}
                  className="w-full px-4 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:ring-2 focus:ring-primary-500 focus:outline-none dark:text-white"
                  disabled={isGenerating}
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2 flex items-center">
                  <BookOpen className="w-4 h-4 mr-2" /> Main Topics & Sub-topics
                </label>
                
                <div className="space-y-3">
                  {subjects.map((subject) => (
                    <div key={subject.id} className="p-3 bg-slate-50/70 dark:bg-slate-800/40 rounded-xl border border-slate-200/80 dark:border-slate-700/80 space-y-2">
                      <div className="flex space-x-2">
                        <input
                          type="text"
                          placeholder="Main topic (e.g. Photosynthesis)"
                          value={subject.name}
                          onChange={(e) => handleSubjectChange(subject.id, 'name', e.target.value)}
                          className="flex-grow px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:ring-2 focus:ring-primary-500 focus:outline-none dark:text-white text-sm"
                          disabled={isGenerating}
                          required
                        />
                        <select
                          value={subject.priority}
                          onChange={(e) => handleSubjectChange(subject.id, 'priority', e.target.value)}
                          className="w-28 px-2 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:ring-2 focus:ring-primary-500 focus:outline-none dark:text-white text-sm"
                          disabled={isGenerating}
                        >
                          <option>High</option>
                          <option>Medium</option>
                          <option>Low</option>
                        </select>
                        {subjects.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveSubject(subject.id)}
                            className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                            disabled={isGenerating}
                          >
                            <Trash2 className="w-5 h-5" />
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        placeholder="Sub-topics optional (comma-separated, else AI generates)"
                        value={subject.subTopicsText || ''}
                        onChange={(e) => handleSubjectChange(subject.id, 'subTopicsText', e.target.value)}
                        className="w-full px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:ring-2 focus:ring-primary-500 focus:outline-none dark:text-white text-xs"
                        disabled={isGenerating}
                      />
                    </div>
                  ))}
                </div>
                
                <button
                  type="button"
                  onClick={handleAddSubject}
                  disabled={isGenerating}
                  className="mt-3 text-sm text-primary-600 dark:text-primary-400 font-medium flex items-center hover:text-primary-700 transition-colors disabled:opacity-50"
                >
                  <Plus className="w-4 h-4 mr-1" /> Add Topic
                </button>
              </div>

              {plannerError && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs">
                  {plannerError}
                </div>
              )}

              <button
                type="submit"
                disabled={isGenerating}
                className="w-full py-3 bg-primary-600 hover:bg-primary-700 text-white rounded-xl font-semibold transition-colors shadow-lg shadow-primary-500/30 disabled:opacity-70 flex items-center justify-center"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="animate-spin -ml-1 mr-2 h-5 w-5" />
                    Generating Sub-topic Plan...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 mr-2" />
                    Generate Timetable
                  </>
                )}
              </button>
            </form>
          </motion.div>
        </div>

        {/* Generated Plan View */}
        <div className="md:col-span-7">
          {currentPlan ? (
            <motion.div 
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              className="glass-panel p-6 rounded-2xl h-full"
            >
              <div className="flex justify-between items-start mb-8">
                <div>
                  <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Your Study Plan</h2>
                  <p className="text-slate-500 dark:text-slate-400 mt-1">
                    {formatDuration(currentPlan.hoursPerDay * 60)}/day across {currentPlan.daysUntil} days ({formatDuration(currentPlan.hoursPerDay * 60 * currentPlan.daysUntil)} total).
                  </p>
                </div>
                <div className="text-right bg-primary-50 dark:bg-primary-900/20 px-4 py-2 rounded-lg border border-primary-100 dark:border-primary-800/50">
                  <div className="text-xs font-semibold text-primary-600 dark:text-primary-400 uppercase tracking-wider">Exam In</div>
                  <div className="text-2xl font-bold text-primary-700 dark:text-primary-300">{currentPlan.daysUntil} <span className="text-base font-medium">Days</span></div>
                </div>
              </div>

              <div className="space-y-6">
                <h3 className="font-semibold text-slate-900 dark:text-white text-lg flex items-center">
                  <Layers className="w-5 h-5 mr-2 text-primary-500" />
                  Topic & Sub-topic Time Allocation:
                </h3>
                
                {currentPlan.subjects.map((sub, idx) => {
                  const mainDailyMins = sub.dailyMinutes ?? Math.round(Number(sub.dailyHours) * 60);
                  const mainTotalMins = sub.totalMinutes ?? mainDailyMins * currentPlan.daysUntil;
                  const subTopics = sub.subTopics || [];

                  return (
                    <div key={idx} className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-sm overflow-hidden">
                      {/* Main Topic Header */}
                      <div className="p-4 flex flex-wrap items-center justify-between gap-3 bg-slate-50/80 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700">
                        <div className="flex items-center space-x-3">
                          <div className={`w-3 h-3 rounded-full ${
                            sub.priority === 'High' ? 'bg-red-500' : sub.priority === 'Medium' ? 'bg-amber-500' : 'bg-green-500'
                          }`} />
                          <div>
                            <div className="font-bold text-slate-900 dark:text-white text-base">{sub.name}</div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">{sub.priority} Priority • Main Topic</div>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300 font-bold text-sm">
                            <Clock className="w-3.5 h-3.5" />
                            {formatDuration(mainDailyMins)}/day
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            Total: {formatDuration(mainTotalMins)}
                          </div>
                        </div>
                      </div>

                      {/* Sub-topics Breakdown */}
                      {subTopics.length > 0 && (
                        <div className="p-4 space-y-3">
                          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Sub-topics Breakdown
                          </div>
                          {subTopics.map((st, stIdx) => {
                            const pct = mainDailyMins > 0 ? Math.min(100, Math.round((st.minutesPerDay / mainDailyMins) * 100)) : 0;
                            const stTotal = st.totalMinutes ?? st.minutesPerDay * currentPlan.daysUntil;
                            return (
                              <div key={stIdx} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-700/60">
                                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                                  <div>
                                    <div className="font-medium text-sm text-slate-900 dark:text-white">{st.name}</div>
                                    {st.focus && (
                                      <div className="text-xs text-slate-500 dark:text-slate-400">{st.focus}</div>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 font-semibold text-xs">
                                      {formatDuration(st.minutesPerDay)}/day
                                    </span>
                                    <span className="text-xs text-slate-500 dark:text-slate-400">
                                      ({formatDuration(stTotal)} total)
                                    </span>
                                  </div>
                                </div>
                                <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-primary-500 rounded-full transition-all"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="mt-8 p-4 bg-blue-50 dark:bg-blue-900/20 rounded-xl border border-blue-100 dark:border-blue-800/30">
                <h4 className="font-medium text-blue-900 dark:text-blue-100 flex items-center mb-2">
                  <BookOpen className="w-4 h-4 mr-2" />
                  Study Tips
                </h4>
                <ul className="text-sm text-blue-800 dark:text-blue-200 space-y-1 ml-6 list-disc">
                  <li>Take a 5-minute break every 25 minutes (Pomodoro technique).</li>
                  <li>Review high-priority topics and sub-topics when your energy is highest.</li>
                  <li>Stay hydrated and get 8 hours of sleep.</li>
                </ul>
              </div>

            </motion.div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center glass-panel p-12 rounded-2xl border-dashed border-2 border-slate-300 dark:border-slate-700 text-center opacity-70">
              <CalendarIcon className="w-16 h-16 text-slate-400 mb-4" />
              <h3 className="text-xl font-medium text-slate-600 dark:text-slate-300">No Plan Generated</h3>
              <p className="text-slate-500 mt-2 max-w-sm">Add your main topics on the left and we'll break them into sub-topics with exact daily and total study times.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default StudyPlanner;
