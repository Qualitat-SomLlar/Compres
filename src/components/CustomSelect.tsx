import React, { useState, useRef, useEffect, useId } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '../lib/utils';

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
}

interface CustomSelectProps {
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  error?: string;
}

export default function CustomSelect({ options, value, onChange, placeholder = "Selecciona...", error }: CustomSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const listboxId = useId();

  const selectedOption = options.find(o => o.value === value);

  // Tancar en fer clic (o tocar) fora del component
  useEffect(() => {
    function handleClickOutside(event: MouseEvent | TouchEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, []);

  // En obrir, el focus va a l'opció seleccionada (o a la primera)
  useEffect(() => {
    if (!isOpen) return;
    const selectedIndex = Math.max(0, options.findIndex(o => o.value === value));
    optionRefs.current[selectedIndex]?.focus();
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = (returnFocus = true) => {
    setIsOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
      e.preventDefault();
      setIsOpen(true);
    } else if (e.key === 'Escape' && isOpen) {
      e.preventDefault();
      close();
    }
  };

  const handleListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = optionRefs.current.findIndex(el => el === document.activeElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      optionRefs.current[Math.min(options.length - 1, currentIndex + 1)]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      optionRefs.current[Math.max(0, currentIndex - 1)]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      optionRefs.current[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      optionRefs.current[options.length - 1]?.focus();
    } else if (e.key === 'Tab') {
      setIsOpen(false);
    }
  };

  return (
    <div className="relative" ref={wrapperRef}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        onKeyDown={handleTriggerKeyDown}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        aria-invalid={error ? true : undefined}
        className={cn(
          "w-full flex items-center justify-between input-field text-left transition-all",
          isOpen && "border-brand-primary shadow-sm shadow-brand-primary/10",
          error && "border-red-500"
        )}
      >
        {selectedOption ? (
          <div>
            <p className="text-xs font-bold text-white">{selectedOption.label}</p>
            {selectedOption.description && (
              <p className="text-[9px] text-slate-500 uppercase tracking-tight">{selectedOption.description}</p>
            )}
          </div>
        ) : (
          <span className="text-xs text-slate-600 font-medium italic">{placeholder}</span>
        )}
        <ChevronDown size={14} className={cn("text-slate-500 transition-transform", isOpen && "rotate-180")} aria-hidden="true" />
      </button>

      {isOpen && (
        <div className="absolute z-50 w-full mt-2 bg-[#151c2c] border border-white/10 rounded-lg shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
          <div
            id={listboxId}
            role="listbox"
            className="max-h-60 overflow-y-auto py-2"
            onKeyDown={handleListKeyDown}
          >
            {options.length === 0 ? (
              <div className="p-4 text-center">
                <p className="text-xs text-slate-600 font-medium">No hi ha opcions</p>
              </div>
            ) : (
              options.map((option, index) => (
                <button
                  key={option.value}
                  ref={el => { optionRefs.current[index] = el; }}
                  type="button"
                  role="option"
                  aria-selected={value === option.value}
                  onClick={() => {
                    onChange(option.value);
                    close();
                  }}
                  className={cn(
                    "w-full flex items-center justify-between px-4 py-3 hover:bg-brand-primary/15 focus-visible:bg-brand-primary/15 focus-visible:outline-none transition-colors group",
                    value === option.value && "bg-brand-primary/5"
                  )}
                >
                  <div className="text-left">
                    <p className={cn(
                      "text-xs font-bold transition-colors",
                      value === option.value ? "text-brand-primary" : "text-white group-hover:text-brand-primary"
                    )}>
                      {option.label}
                    </p>
                    {option.description && (
                      <p className="text-[10px] text-slate-500 mt-0.5">{option.description}</p>
                    )}
                  </div>
                  {value === option.value && <Check size={14} className="text-brand-primary shrink-0" aria-hidden="true" />}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
