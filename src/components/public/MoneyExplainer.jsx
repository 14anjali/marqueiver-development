// import { useEffect, useMemo, useState } from 'react';
// import { api } from '../../lib/api';
// import { Money, Skeleton } from '../feedback';
// import { Reveal, RevealItem, fadeUp } from './motion';
// import * as Icons from '../icons';

// export default function MoneyExplainer({ side = 'creator' }) {
//   const [pct, setPct] = useState(null);
//   const [failed, setFailed] = useState(false);
//   const [value, setValue] = useState(40000);

//   useEffect(() => {
//     let live = true;

//     api.platformStats()
//       .then(({ data }) => {
//         if (!live) return;

//         if (typeof data?.commissionPct === 'number') {
//           setPct(data.commissionPct);
//         } else {
//           setFailed(true);
//         }
//       })
//       .catch(() => {
//         if (live) setFailed(true);
//       });

//     return () => {
//       live = false;
//     };
//   }, []);

//   const { commission, net, creatorShare } = useMemo(() => {
//     if (pct === null) {
//       return {
//         commission: 0,
//         net: 0,
//         creatorShare: 0,
//       };
//     }

//     const commissionAmount = Math.round((value * pct) / 100);
//     const netAmount = value - commissionAmount;

//     return {
//       commission: commissionAmount,
//       net: netAmount,
//       creatorShare: value > 0
//         ? (netAmount / value) * 100
//         : 0,
//     };
//   }, [value, pct]);

//   if (failed) return null;

//   const loading = pct === null;
//   const isCreator = side === 'creator';

//   return (
//     <section className="py-7 md:py-9 bg-white">
//       <div className="container-wide">

//         {/* ================= HEADER ================= */}
//         <Reveal className="max-w-3xl mb-5">

//           <RevealItem variants={fadeUp}>
//             <div className="flex items-center gap-3">
//               <span
//                 className="
//                   inline-flex h-8 w-8
//                   items-center justify-center
//                   rounded-lg
//                   bg-brand-50
//                   border border-brand-100
//                   shadow-[0_0_20px_rgba(168,85,247,0.16)]
//                 "
//                 aria-hidden="true"
//               >
//                 <Icons.FileText className="w-4 h-4 text-brand-600" />
//               </span>

//               <p className="eyebrow !text-brand-600 !mb-0">
//                 {isCreator ? 'Creator earnings' : 'Campaign cost'}
//               </p>
//             </div>
//           </RevealItem>

//           <RevealItem variants={fadeUp}>
//             <h2
//               className="
//                 text-3xl sm:text-4xl
//                 font-display font-extrabold
//                 tracking-tight text-ink
//                 max-w-xl mt-3
//               "
//             >
//               {isCreator
//                 ? 'See exactly what you take home.'
//                 : 'Know exactly what your campaign costs.'}
//             </h2>
//           </RevealItem>

//           <RevealItem variants={fadeUp}>
//             <p
//               className="
//                 text-sm text-ink-soft
//                 mt-2 max-w-xl
//                 leading-relaxed
//               "
//             >
//               {isCreator
//                 ? 'Adjust the campaign value and see your estimated payout instantly.'
//                 : 'Set the collaboration value and see how the amount is distributed.'}
//             </p>
//           </RevealItem>

//         </Reveal>

//         {/* ================= CALCULATOR ================= */}
//         <Reveal>
//           <div
//             className="
//               relative overflow-hidden
//               rounded-2xl
//               border border-brand-100
//               bg-[#fcfaff]
//               shadow-[0_18px_55px_rgba(80,35,120,0.08)]
//               transition-all duration-500
//               hover:shadow-[0_22px_65px_rgba(80,35,120,0.12)]
//             "
//           >

//             {/* Background glow */}
//             <div
//               aria-hidden="true"
//               className="
//                 absolute
//                 -top-28 -right-24
//                 w-64 h-64
//                 rounded-full
//                 bg-purple-500/10
//                 blur-3xl
//                 pointer-events-none
//               "
//             />

//             <div
//               aria-hidden="true"
//               className="
//                 absolute
//                 -bottom-32 -left-24
//                 w-64 h-64
//                 rounded-full
//                 bg-pink-500/[0.07]
//                 blur-3xl
//                 pointer-events-none
//               "
//             />

//             <div className="relative grid lg:grid-cols-[0.9fr_1.1fr]">

//               {/* ================= LEFT ================= */}
//               <div
//                 className="
//                   p-4 sm:p-5 lg:p-6
//                   border-b lg:border-b-0
//                   lg:border-r border-brand-100
//                 "
//               >

//                 <div className="flex items-center justify-between gap-3">

//                   <div>
//                     <p className="text-xs font-semibold text-ink">
//                       Campaign value
//                     </p>

//                     <p className="text-[10px] text-muted mt-0.5">
//                       Drag to explore
//                     </p>
//                   </div>

//                   {/* Commission badge */}
//                   <span
//                     className="
//                       inline-flex items-center
//                       rounded-full
//                       bg-purple-50
//                       border border-purple-100
//                       px-2.5 py-1
//                       text-[10px]
//                       font-semibold
//                       text-purple-700
//                       shadow-[0_4px_14px_rgba(124,58,237,0.08)]
//                     "
//                   >
//                     {loading ? '...' : `${pct}% commission`}
//                   </span>

//                 </div>

//                 {/* Amount */}
//                 <div className="mt-3">

//                   <div
//                     className="
//                       text-3xl sm:text-4xl
//                       font-display
//                       font-extrabold
//                       tracking-tight
//                       text-ink
//                     "
//                   >
//                     <Money amount={value} />
//                   </div>

//                 </div>

//                 {/* Slider */}
//                 <div className="mt-4">

//                   <input
//                     id="mq-value"
//                     type="range"
//                     min={5000}
//                     max={500000}
//                     step={2500}
//                     value={value}
//                     onChange={(e) =>
//                       setValue(Number(e.target.value))
//                     }
//                     disabled={loading}
//                     className="
//                       w-full
//                       accent-brand-600
//                       focusable
//                       disabled:opacity-40
//                     "
//                     aria-label="Campaign value"
//                   />

//                   <div
//                     className="
//                       flex justify-between
//                       mt-1.5
//                       text-[9px]
//                       text-muted
//                     "
//                   >
//                     <span>₹5K</span>
//                     <span>₹5L</span>
//                   </div>

//                 </div>

//                 {/* Quick values */}
//                 <div className="flex flex-wrap gap-1.5 mt-3">

//                   {[25000, 50000, 100000, 250000].map((amount) => (
//                     <button
//                       key={amount}
//                       type="button"
//                       onClick={() => setValue(amount)}
//                       disabled={loading}
//                       className={`
//                         rounded-full
//                         px-2.5 py-1
//                         text-[10px]
//                         font-semibold
//                         border
//                         transition-all
//                         duration-200
//                         hover:-translate-y-0.5
//                         ${
//                           value === amount
//                             ? `
//                               border-purple-300
//                               bg-gradient-to-r
//                               from-purple-50
//                               to-pink-50
//                               text-purple-700
//                               shadow-[0_4px_12px_rgba(124,58,237,0.10)]
//                             `
//                             : `
//                               border-line
//                               bg-white
//                               text-ink-soft
//                               hover:border-purple-200
//                               hover:text-purple-700
//                             `
//                         }
//                         disabled:opacity-40
//                       `}
//                     >
//                       <Money amount={amount} />
//                     </button>
//                   ))}

//                 </div>

//                 {/* Info */}
//                 <div className="mt-4 flex gap-2">

//                   <div
//                     className="
//                       shrink-0
//                       w-6 h-6
//                       rounded-lg
//                       bg-gradient-to-br
//                       from-purple-50
//                       to-pink-50
//                       border border-purple-100
//                       grid place-items-center
//                     "
//                   >
//                     <Icons.ShieldCheck
//                       className="w-3.5 h-3.5 text-purple-600"
//                     />
//                   </div>

//                   <p
//                     className="
//                       text-[10px]
//                       text-muted
//                       leading-relaxed
//                     "
//                   >
//                     {isCreator
//                       ? 'The applicable commission rate is shown before you accept.'
//                       : 'The amount you agree with the creator is the amount you fund.'}
//                   </p>

//                 </div>

//               </div>

//               {/* ================= RIGHT ================= */}
//               <div className="p-4 sm:p-5 lg:p-6 bg-white/80">

//                 <div>
//                   <p className="text-xs font-semibold text-ink">
//                     Campaign breakdown
//                   </p>

//                   <p className="text-[10px] text-muted mt-0.5">
//                     Based on the selected value
//                   </p>
//                 </div>

//                 {loading ? (

//                   <div
//                     aria-busy="true"
//                     aria-live="polite"
//                     className="mt-5"
//                   >
//                     <Skeleton className="h-9 w-32 rounded-lg" />

//                     <Skeleton
//                       className="h-1.5 w-full mt-5 rounded-full"
//                     />

//                     <Skeleton
//                       className="h-4 w-full mt-5 rounded"
//                     />

//                     <Skeleton
//                       className="h-4 w-4/5 mt-3 rounded"
//                     />
//                   </div>

//                 ) : (

//                   <>
//                     {/* ================= PAYOUT CARD ================= */}
//                     <div
//                       className="
//                         group
//                         relative
//                         overflow-hidden
//                         mt-4
//                         rounded-xl
//                         px-4 py-4
//                         text-white
//                         bg-gradient-to-br
//                         from-[#21102f]
//                         via-[#321143]
//                         to-[#541337]
//                         shadow-[0_12px_35px_rgba(70,20,80,0.18)]
//                         transition-all duration-300
//                         hover:-translate-y-0.5
//                         hover:shadow-[0_16px_40px_rgba(100,20,90,0.24)]
//                       "
//                     >

//                       {/* Glow */}
//                       <div
//                         aria-hidden="true"
//                         className="
//                           absolute
//                           -right-10 -top-10
//                           w-28 h-28
//                           rounded-full
//                           bg-pink-500/20
//                           blur-2xl
//                           transition-transform
//                           duration-500
//                           group-hover:scale-125
//                         "
//                       />

//                       <div className="relative">

//                         <div
//                           className="
//                             flex items-center
//                             justify-between
//                           "
//                         >

//                           <span
//                             className="
//                               text-[11px]
//                               text-white/60
//                             "
//                           >
//                             {isCreator
//                               ? 'You receive'
//                               : 'Creator receives'}
//                           </span>

//                           <span
//                             className="
//                               rounded-full
//                               bg-white/10
//                               border border-white/10
//                               px-2 py-0.5
//                               text-[9px]
//                               font-semibold
//                               text-white/75
//                             "
//                           >
//                             {creatorShare.toFixed(1)}%
//                           </span>

//                         </div>

//                         <div
//                           className="
//                             mt-1
//                             text-2xl sm:text-3xl
//                             font-display
//                             font-extrabold
//                           "
//                         >
//                           <Money
//                             amount={net}
//                             animate
//                            className='text-white'
//                           />
//                         </div>

//                         {/* Purple / pink progress */}
//                         <div
//                           className="
//                             mt-3
//                             h-1.5
//                             rounded-full
//                             bg-white/10
//                             overflow-hidden
//                           "
//                         >
//                           <div
//                             className="
//                               h-full
//                               rounded-full
//                               bg-gradient-to-r
//                               from-violet-400
//                               via-purple-400
//                               to-pink-400
//                               shadow-[0_0_12px_rgba(217,70,239,0.45)]
//                               transition-all duration-500
//                             "
//                             style={{
//                               width: `${creatorShare}%`,
//                             }}
//                           />
//                         </div>

//                         <p
//                           className="
//                             mt-1.5
//                             text-[9px]
//                             text-white/45
//                           "
//                         >
//                           of the collaboration value
//                         </p>

//                       </div>
//                     </div>

//                     {/* ================= BREAKDOWN ================= */}
//                     <div className="mt-4">

//                       {/* Collaboration */}
//                       <div
//                         className="
//                           flex items-center
//                           justify-between gap-3
//                           py-2
//                           border-b border-line
//                           transition-colors
//                           hover:bg-purple-50/30
//                         "
//                       >

//                         <div>
//                           <p
//                             className="
//                               text-[11px]
//                               font-medium
//                               text-ink
//                             "
//                           >
//                             Collaboration value
//                           </p>

//                           <p
//                             className="
//                               text-[9px]
//                               text-muted
//                             "
//                           >
//                             Agreed campaign amount
//                           </p>
//                         </div>

//                         <span
//                           className="
//                             tnum
//                             text-xs
//                             font-semibold
//                             text-ink
//                           "
//                         >
//                           <Money amount={value} />
//                         </span>

//                       </div>

//                       {/* Commission */}
//                       <div
//                         className="
//                           flex items-center
//                           justify-between gap-3
//                           py-2
//                           border-b border-line
//                           transition-colors
//                           hover:bg-purple-50/30
//                         "
//                       >

//                         <div>
//                           <p
//                             className="
//                               text-[11px]
//                               font-medium
//                               text-ink
//                             "
//                           >
//                             Marqueiver commission
//                           </p>

//                           <p
//                             className="
//                               text-[9px]
//                               text-muted
//                             "
//                           >
//                             {pct}% of collaboration value
//                           </p>
//                         </div>

//                         <span
//                           className="
//                             tnum
//                             text-xs
//                             font-semibold
//                             text-ink-soft
//                           "
//                         >
//                           − <Money amount={commission} />
//                         </span>

//                       </div>

//                       {/* Final payout */}
//                       <div
//                         className="
//                           mt-2.5
//                           rounded-lg
//                           border border-purple-100
//                           bg-gradient-to-r
//                           from-purple-50
//                           via-fuchsia-50
//                           to-pink-50
//                           px-3 py-2.5
//                           shadow-[0_5px_18px_rgba(124,58,237,0.06)]
//                           transition-all duration-300
//                           hover:shadow-[0_8px_22px_rgba(124,58,237,0.10)]
//                         "
//                       >

//                         <div
//                           className="
//                             flex items-center
//                             justify-between gap-3
//                           "
//                         >

//                           <span
//                             className="
//                               text-[11px]
//                               font-semibold
//                               text-ink
//                             "
//                           >
//                             {isCreator
//                               ? 'Paid to you'
//                               : 'Paid to creator'}
//                           </span>

//                           <span
//                             className="
//                               tnum
//                               text-base
//                               font-display
//                               font-extrabold
//                               bg-gradient-to-r
//                               from-purple-700
//                               to-pink-600
//                               bg-clip-text
//                               text-transparent
//                             "
//                           >
//                             <Money amount={net} />
//                           </span>

//                         </div>

//                       </div>

//                     </div>

//                     {/* Disclaimer */}
//                     <p
//                       className="
//                         text-[9px]
//                         text-muted
//                         mt-3
//                         leading-relaxed
//                       "
//                     >
//                       {isCreator
//                         ? 'The applicable rate is the rate shown when you accept the collaboration. Other applicable deductions, if any, are shown separately on your payout.'
//                         : 'The applicable rate is shown on the deal before the campaign is funded. Cancellation outcomes follow the published campaign terms.'}
//                     </p>

//                   </>
//                 )}

//               </div>
//             </div>
//           </div>
//         </Reveal>

//       </div>
//     </section>
//   );
// }