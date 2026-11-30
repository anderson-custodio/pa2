import React from 'react';
import { Plus, X } from 'lucide-react';
import { MonthRecord, Vinculo, VinculoAlvo } from '../types/finance';
import { VINCULO_ALVOS, vinculoTargets } from '../utils/calculations';

interface Props {
  vinculos: Vinculo[];
  month?: MonthRecord;
  onChange: (vinculos: Vinculo[]) => void;
}

const SELECT_CLASS =
  'bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:border-emerald-500';

const ALVO_LABELS: Partial<Record<VinculoAlvo, string>> = { emprestados: 'A receber' };

const alvoLabel = (alvo: VinculoAlvo) => ALVO_LABELS[alvo] ?? alvoConfig(alvo).label;

const alvoConfig = (alvo: VinculoAlvo) => VINCULO_ALVOS.find(a => a.alvo === alvo)!;

export const formatVinculos = (vinculos: Vinculo[] | undefined) =>
  (vinculos ?? [])
    .map(v => `${v.operacao === 'soma' ? '+' : '−'} ${alvoLabel(v.alvo)} ${v.nome}`)
    .join(' · ');

export const VinculosEditor: React.FC<Props> = ({ vinculos, month, onChange }) => {
  const targetsOf = (alvo: VinculoAlvo) => (month ? vinculoTargets(month, alvo) : []);

  const update = (index: number, next: Vinculo) => onChange(vinculos.map((v, i) => (i === index ? next : v)));

  const changeAlvo = (index: number, alvo: VinculoAlvo) =>
    update(index, { alvo, nome: targetsOf(alvo)[0] ?? '', operacao: alvoConfig(alvo).operacaoPadrao });

  const add = () => {
    const { alvo, operacaoPadrao } = VINCULO_ALVOS[0];
    onChange([...vinculos, { alvo, nome: targetsOf(alvo)[0] ?? '', operacao: operacaoPadrao }]);
  };

  return (
    <div className="space-y-2 text-xs">
      {vinculos.map((v, index) => {
        const names = targetsOf(v.alvo);
        const options = names.includes(v.nome) || !v.nome ? names : [v.nome, ...names];
        return (
          <div key={index} className="flex flex-wrap items-center gap-1.5">
            <select
              value={v.alvo}
              onChange={e => changeAlvo(index, e.target.value as VinculoAlvo)}
              className={SELECT_CLASS}
            >
              {VINCULO_ALVOS.map(a => (
                <option key={a.alvo} value={a.alvo}>
                  {alvoLabel(a.alvo)}
                </option>
              ))}
            </select>
            <select
              value={v.nome}
              onChange={e => update(index, { ...v, nome: e.target.value })}
              className={`${SELECT_CLASS} min-w-0 flex-1`}
            >
              {options.length === 0 && <option value="">Nenhum disponível</option>}
              {options.map(name => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <select
              value={v.operacao}
              onChange={e => update(index, { ...v, operacao: e.target.value as Vinculo['operacao'] })}
              className={SELECT_CLASS}
            >
              <option value="soma">Soma</option>
              <option value="subtrai">Subtrai</option>
            </select>
            <button
              type="button"
              onClick={() => onChange(vinculos.filter((_, i) => i !== index))}
              className="text-slate-500 hover:text-rose-400 p-1 transition"
              title="Remover vínculo"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        onClick={add}
        className="flex items-center gap-1 text-emerald-400 hover:text-emerald-300 font-medium transition"
      >
        <Plus className="w-3.5 h-3.5" /> Adicionar vínculo
      </button>
      <p className="text-[11px] text-slate-500">
        Aplicado quando o lançamento está pago. Parcelas de financiamento incluem juros: abater o valor cheio
        superestima a amortização.
      </p>
    </div>
  );
};
