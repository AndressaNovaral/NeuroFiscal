import { useEffect, useState } from 'react';
import { supabase } from './lib/supabase';
import { validateNFCOMXml, type ValidationResult } from './lib/xmlValidator';
import Auth from './Auth';
import JSZip from 'jszip';
import { 
  LayoutDashboard, 
  Upload as UploadIcon, 
  Activity, 
  AlertTriangle, 
  CheckCircle2, 
  XCircle, 
  Loader2, 
  FileText, 
  Download, 
  ShieldAlert, 
  PlayCircle, 
  X, 
  Printer, 
  PackageSearch, 
  TrendingDown, 
  TrendingUp, 
  ArrowRight, 
  Bot, 
  Sparkles, 
  LogOut, 
  User, 
  Archive, 
  BellRing, 
  Ban, 
  Wallet,
  Lightbulb
} from 'lucide-react';

// --- TIPOS ---
interface HistoricoItem {
  id: number;
  created_at: string;
  cnpj_emitente: string;
  valor_total: number;
  modelo: string;
  uf: string;
  diferenca: number;
  economia: boolean;
  status_validacao: string;
  erro_motivo?: string;
  erro_tag?: string;
  erro_sugestao?: string;
  nsu_simulado?: string;
  serie_simulada?: string;
  user_id?: string;
}

interface FileStatus { 
  name: string; 
  status: 'pending' | 'processing' | 'done' | 'error'; 
  result?: ValidationResult; 
}

interface ErrorStat { 
  tag: string; 
  count: number; 
  percentage: number; 
}

interface Insight { 
  tipo: 'economia' | 'alerta' | 'sugestao'; 
  titulo: string; 
  descricao: string; 
  impacto: string; 
  acao: string; 
}

type ViewType = 'dashboard' | 'upload' | 'audit' | 'consultant';

function App() {
  const [session, setSession] = useState<any>(null);
  const [loadingSession, setLoadingSession] = useState(true);

  // Estados de Navegação e Dados
  const [currentView, setCurrentView] = useState<ViewType>('dashboard');
  const [data, setData] = useState<HistoricoItem[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  
  // Estatísticas do Dashboard
  const [stats, setStats] = useState({ 
    totalFila: 0, 
    aprovadasAutomaticas: 0, 
    bloqueadas: 0, 
    dinheiroMesa: 0,
    aprovacaoRate: 0,
    total: 0,
    aprovadas: 0,
    rejeitadas: 0,
    economia: 0,
    risco: 0
  });
  
  const [bloqueiosRecentes, setBloqueiosRecentes] = useState<HistoricoItem[]>([]);
  const [oportunidadesRecentes, setOportunidadesRecentes] = useState<HistoricoItem[]>([]);
  const [topErrors, setTopErrors] = useState<ErrorStat[]>([]);
  const [insights, setInsights] = useState<Insight[]>([]);

  // Estados de Processamento (Upload/ZIP)
  const [queue, setQueue] = useState<FileStatus[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [selectedReport, setSelectedReport] = useState<HistoricoItem | null>(null);

  // 1. VERIFICA LOGIN
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => { 
      setSession(session); 
      setLoadingSession(false); 
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => { 
      setSession(session); 
      setLoadingSession(false);
    });
    return () => subscription.unsubscribe();
  }, []);

  // 2. BUSCA DADOS E CALCULA ESTATÍSTICAS
  const fetchData = async () => {
    if (!session) return;
    setLoadingData(true);
    
    const { data: historico } = await supabase
      .from('historico_validacoes')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(500);
    
    if (historico) {
      setData(historico);
      
      // Cálculos Gerais
      const calc = historico.reduce((acc, item) => {
        acc.total++;
        if (item.status_validacao.includes('APROVADO') || item.status_validacao.includes('PRONTO')) {
          acc.aprovadas++;
        } else {
          acc.rejeitadas++;
        }
        if (item.economia) acc.economia += Number(item.diferenca); 
        else acc.risco += Number(item.diferenca);
        return acc;
      }, { total: 0, aprovadas: 0, rejeitadas: 0, economia: 0, risco: 0, aprovacaoRate: 0 });

      // Atualiza Stats
      setStats({
        totalFila: historico.length,
        aprovadasAutomaticas: calc.aprovadas,
        bloqueadas: calc.rejeitadas,
        dinheiroMesa: calc.economia,
        aprovacaoRate: calc.total > 0 ? Math.round((calc.aprovadas / calc.total) * 100) : 0,
        total: calc.total,
        aprovadas: calc.aprovadas,
        rejeitadas: calc.rejeitadas,
        economia: calc.economia,
        risco: calc.risco
      });

      // Listas Recentes
      setBloqueiosRecentes(historico.filter(i => !i.status_validacao.includes('APROVADO') && !i.status_validacao.includes('PRONTO')).slice(0, 5));
      setOportunidadesRecentes(historico.filter(i => i.economia).slice(0, 5));

      // Ranking de Erros
      const errorMap: Record<string, number> = {}; 
      let totalErrors = 0;
      historico.forEach(item => { 
        if ((!item.status_validacao.includes('APROVADO') && !item.status_validacao.includes('PRONTO')) && item.erro_tag) { 
          errorMap[item.erro_tag] = (errorMap[item.erro_tag] || 0) + 1; 
          totalErrors++; 
        }
      });
      const ranking = Object.entries(errorMap)
        .map(([tag, count]) => ({ tag, count, percentage: totalErrors > 0 ? Math.round((count / totalErrors) * 100) : 0 }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 4);
      setTopErrors(ranking);

      // Insights Inteligentes
      const novosInsights: Insight[] = [];
      if (calc.rejeitadas > 0) novosInsights.push({ tipo: 'alerta', titulo: 'Bloqueios na Fila', descricao: `Existem ${calc.rejeitadas} notas impedidas de emissão.`, impacto: 'Risco de Parada', acao: 'Verificar Bloqueios' });
      if (calc.economia > 500) novosInsights.push({ tipo: 'economia', titulo: 'Oportunidade Tributária', descricao: 'Sua configuração de SVA está gerando economia.', impacto: `+ R$ ${calc.economia.toFixed(2)}`, acao: 'Ver Detalhes' });
      if (novosInsights.length === 0) novosInsights.push({ tipo: 'sugestao', titulo: 'Operação Estável', descricao: 'O fluxo de emissão está saudável.', impacto: 'Baixo Risco', acao: 'Monitorar' });
      setInsights(novosInsights);
    }
    setLoadingData(false);
  };

  // Polling (Atualização Automática a cada 10s)
  useEffect(() => { 
    if(session) {
        fetchData();
        const interval = setInterval(fetchData, 10000);
        return () => clearInterval(interval);
    }
  }, [currentView, session]);

  const handleLogout = async () => { await supabase.auth.signOut(); };

  // --- AÇÃO DO CLIQUE NO CARD DO CONSULTOR (CORREÇÃO) ---
  const handleInsightClick = (tipo: string) => {
    if (tipo === 'alerta' || tipo === 'economia') {
      setCurrentView('audit'); // Leva para a tabela detalhada
    } else {
      setCurrentView('dashboard');
    }
  };

  // --- SIMULAÇÃO DE ERP ---
  const simularEntradaERP = async () => {
    if (!session) return;
    setIsProcessing(true);
    const batchToSave = [];
    for (let i = 0; i < 5; i++) {
        const isError = Math.random() > 0.7;
        const isEconomy = Math.random() > 0.5;
        batchToSave.push({
            cnpj_emitente: '12.345.678/0001-99',
            valor_total: 100 + Math.random() * 200,
            modelo: '62', uf: 'SP',
            cenario_atual: 10, cenario_reforma: 8, diferenca: isEconomy ? 5.50 : -2.00,
            economia: isEconomy,
            status_validacao: isError ? 'BLOQUEADO_ERP' : 'APROVADO_AUTO',
            erro_motivo: isError ? (Math.random() > 0.5 ? 'CPF Inválido' : 'Valor Zerado') : null,
            erro_tag: isError ? (Math.random() > 0.5 ? 'Cadastro Cliente' : 'Financeiro') : null,
            erro_sugestao: isError ? 'Corrigir no ERP.' : null,
            nsu_simulado: Math.floor(Math.random() * 999999).toString(),
            serie_simulada: '1',
            user_id: session.user.id
        });
    }
    try { await supabase.from('historico_validacoes').insert(batchToSave); } catch (e) { console.error(e); }
    setIsProcessing(false); fetchData();
  };

  const identificarErroDetalhado = (errors: string[]) => {
    const erroTexto = errors.join(' ');
    if (erroTexto.includes('CNPJ')) return { tag: 'Cadastro Cliente', motivo: 'Documento Inválido', sugestao: 'Corrigir CPF/CNPJ.' };
    if (erroTexto.includes('Valor')) return { tag: 'Financeiro', motivo: 'Valor Zerado', sugestao: 'Ajustar contrato.' };
    return { tag: 'Estrutura XML', motivo: 'Arquivo Inválido', sugestao: 'Contatar suporte.' };
  };

  // --- UPLOAD ZIP REAL ---
  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    
    setIsProcessing(true);
    setProgress(0);
    setQueue([]); 

    const batchToSave: any[] = [];
    const newQueue: FileStatus[] = [];
    let totalFilesToProcess = 0;
    let processedCount = 0;

    const processXMLContent = (content: string, fileName: string) => {
        const validation = validateNFCOMXml(content);
        let detalheErro = { tag: '', motivo: '', sugestao: '' };
        if (!validation.isValid) detalheErro = identificarErroDetalhado(validation.errors);

        newQueue.push({ name: fileName, status: 'done', result: validation });

        if (validation.details.simulacaoTributaria) {
            batchToSave.push({
                cnpj_emitente: validation.details.cnpjEmitente || 'DESCONHECIDO',
                valor_total: validation.details.valorTotal || 0,
                modelo: validation.details.modelo || '62', uf: validation.details.uf || 'BR',
                cenario_atual: validation.details.simulacaoTributaria.cenarioAtual,
                cenario_reforma: validation.details.simulacaoTributaria.cenarioReforma,
                diferenca: validation.details.simulacaoTributaria.diferenca,
                economia: validation.details.simulacaoTributaria.economia,
                status_validacao: validation.isValid ? 'PRONTO_ENVIO' : 'BLOQUEADO_PREVIA',
                erro_tag: detalheErro.tag, erro_motivo: detalheErro.motivo, erro_sugestao: detalheErro.sugestao,
                nsu_simulado: 'ZIP', serie_simulada: '1', user_id: session.user.id
            });
        }
    };

    try {
        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            if (file.name.endsWith('.zip')) {
                const zip = new JSZip();
                const zipContent = await zip.loadAsync(file);
                const fileNames = Object.keys(zipContent.files).filter(name => name.endsWith('.xml'));
                totalFilesToProcess += fileNames.length;

                for (const fileName of fileNames) {
                    const xmlString = await zipContent.files[fileName].async("string");
                    processXMLContent(xmlString, fileName);
                    processedCount++;
                    if (processedCount % 5 === 0) setProgress(Math.round((processedCount / totalFilesToProcess) * 100));
                }
            } else if (file.name.endsWith('.xml')) {
                totalFilesToProcess++;
                const content = await file.text();
                processXMLContent(content, file.name);
                processedCount++;
            }
        }
        setQueue(newQueue);
        setProgress(90);
        
        const chunkSize = 50;
        for (let i = 0; i < batchToSave.length; i += chunkSize) {
            const chunk = batchToSave.slice(i, i + chunkSize);
            await supabase.from('historico_validacoes').insert(chunk);
        }

    } catch (error) {
        console.error("Erro ZIP:", error);
        alert("Erro ao ler arquivo.");
    }

    setProgress(100);
    setTimeout(() => setIsProcessing(false), 1000);
    fetchData();
  };
  
  // --- GERAR EXCEL REAL ---
  const handleExportExcel = () => {
    const dataAtual = new Date().toLocaleString();
    const exportData = data; 
    
    // Configuração de Estilo para Excel (Separador de Milhar)
    const numberStyle = "mso-number-format:'\\#\\,\\#\\#0\\.00';";

    let table = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
      <head><meta http-equiv="content-type" content="application/vnd.ms-excel; charset=UTF-8"></head>
      <body>
        <h2 style="font-family: Arial;">NeuroFiscal - Relatório de Auditoria</h2>
        <p style="font-family: Arial;"><b>Data:</b> ${dataAtual}</p>
        <p style="font-family: Arial;"><b>Resumo:</b> ${stats.totalFila} notas analisadas. ${stats.bloqueadas} bloqueadas.</p>
        <br/>
        <table border="1" style="font-family: Arial, sans-serif; border-collapse: collapse;">
          <thead>
            <tr style="background-color: #0f172a; color: white; text-align: center; font-weight: bold;">
              <th style="padding:10px;">ID</th>
              <th style="padding:10px;">Data</th>
              <th style="padding:10px;">CNPJ Cliente</th>
              <th style="padding:10px;">Valor (R$)</th>
              <th style="padding:10px;">Status</th>
              <th style="padding:10px; background-color: #b45309;">Área do Erro</th>
              <th style="padding:10px; background-color: #b45309;">Motivo do Bloqueio</th>
              <th style="padding:10px; background-color: #15803d;">COMO RESOLVER</th>
              <th style="padding:10px;">Impacto Financeiro</th>
            </tr>
          </thead>
          <tbody>
    `;

    exportData.forEach(item => {
      const isError = !item.status_validacao.includes('APROVADO') && !item.status_validacao.includes('PRONTO');
      const rowColor = isError ? '#fff1f2' : '#ffffff';
      const statusColor = isError ? '#b91c1c' : '#15803d';
      const statusText = isError ? 'BLOQUEADO' : 'LIBERADO';

      table += `
        <tr style="background-color: ${rowColor};">
          <td style="padding:5px; text-align:center;">${item.id}</td>
          <td style="padding:5px; text-align:center;">${new Date(item.created_at).toLocaleString()}</td>
          <td style="padding:5px; text-align:center; mso-number-format:'\@';">${item.cnpj_emitente}</td>
          <td style="padding:5px; text-align:right; ${numberStyle}">${item.valor_total.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</td>
          <td style="padding:5px; text-align:center; color: ${statusColor}; font-weight:bold;">${statusText}</td>
          <td style="padding:5px; font-weight:bold; color: #7f1d1d;">${item.erro_tag || '-'}</td>
          <td style="padding:5px;">${item.erro_motivo || '-'}</td>
          <td style="padding:5px; background-color: ${isError ? '#f0fdf4' : 'transparent'}; font-weight:bold; color: #14532d;">${item.erro_sugestao || 'Nenhuma ação'}</td>
          <td style="padding:5px; text-align:right; ${numberStyle}">${item.economia ? '+' : ''} ${item.diferenca.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</td>
        </tr>
      `;
    });

    table += `</tbody></table></body></html>`;

    const blob = new Blob([table], { type: 'application/vnd.ms-excel' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `Auditoria_NeuroFiscal_${new Date().toISOString().slice(0,10)}.xls`;
    document.body.appendChild(link);
    link.click();
  };

  if (loadingSession) return <div className="min-h-screen flex items-center justify-center bg-slate-900 text-white"><Loader2 className="animate-spin w-8 h-8"/></div>;
  if (!session) return <Auth />;

  return (
    <div className="min-h-screen bg-slate-50 font-sans flex relative">
      <aside className="w-64 bg-slate-900 text-white p-6 hidden md:flex flex-col fixed h-full z-10">
        <div className="flex items-center gap-2 mb-10"><Activity className="w-8 h-8 text-indigo-400" /><h1 className="text-xl font-bold">NeuroFiscal <span className="text-xs bg-indigo-600 px-2 py-0.5 rounded">AUTO</span></h1></div>
        <nav className="space-y-2 flex-1">
          <button onClick={() => setCurrentView('dashboard')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${currentView === 'dashboard' ? 'bg-indigo-600' : 'hover:bg-slate-800'}`}><LayoutDashboard className="w-5 h-5" /> Monitoramento</button>
          <button onClick={() => setCurrentView('upload')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${currentView === 'upload' ? 'bg-indigo-600' : 'hover:bg-slate-800'}`}><UploadIcon className="w-5 h-5" /> Importação ZIP</button>
          <button onClick={() => setCurrentView('consultant')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors border border-purple-500/30 ${currentView === 'consultant' ? 'bg-purple-900/50 text-purple-200' : 'text-purple-300 hover:bg-slate-800'}`}><Bot className="w-5 h-5" /> Consultor IA</button>
          <button onClick={() => setCurrentView('audit')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${currentView === 'audit' ? 'bg-red-900/40 text-red-200 border border-red-900/50' : 'hover:bg-slate-800'}`}><PackageSearch className="w-5 h-5" /> Auditoria Detalhada</button>
        </nav>
        <div className="pt-6 border-t border-slate-700">
            <p className="text-xs text-slate-400 mb-2">Conexão ERP: <span className="text-emerald-400 font-bold">ATIVA ●</span></p>
            <button onClick={handleLogout} className="w-full flex items-center gap-2 text-red-400 hover:text-red-300 text-sm"><LogOut className="w-4 h-4" /> Desconectar</button>
        </div>
      </aside>

      <main className="flex-1 md:ml-64 p-8">
        {/* DASHBOARD */}
        {currentView === 'dashboard' && (
          <div className="animate-fade-in space-y-8">
            <header className="flex justify-between items-center">
              <div><h2 className="text-3xl font-bold text-slate-800 flex items-center gap-2"><Activity className="w-8 h-8 text-indigo-600"/> Monitoramento de Emissão</h2><p className="text-slate-500">Acompanhando fila de processamento do ERP.</p></div>
              <button onClick={simularEntradaERP} disabled={isProcessing} className="bg-indigo-600 text-white px-6 py-3 rounded-lg font-bold shadow-lg hover:bg-indigo-500 flex items-center gap-2 transition-all">{isProcessing ? <Loader2 className="animate-spin"/> : <BellRing className="w-5 h-5"/>} Simular Entrada ERP</button>
            </header>
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
               <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between"><p className="text-sm text-slate-500 font-bold uppercase">Notas na Fila</p><h3 className="text-3xl font-bold text-slate-700">{stats.totalFila}</h3><div className="h-1 w-full bg-slate-100 mt-2 rounded"><div className="h-1 bg-slate-400 rounded" style={{width: '100%'}}></div></div></div>
               <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between"><p className="text-sm text-emerald-600 font-bold uppercase flex items-center gap-1"><CheckCircle2 className="w-4 h-4"/> Aprovadas</p><h3 className="text-3xl font-bold text-emerald-700">{stats.aprovadasAutomaticas}</h3><p className="text-xs text-slate-400 mt-1">Prontas para envio</p></div>
               <div className="bg-red-50 p-5 rounded-xl border border-red-200 shadow-sm flex flex-col justify-between ring-2 ring-red-100"><div className="flex justify-between"><p className="text-sm text-red-600 font-bold uppercase flex items-center gap-1"><Ban className="w-4 h-4"/> Bloqueadas</p><span className="bg-red-200 text-red-800 text-xs px-2 py-0.5 rounded-full font-bold animate-pulse">AÇÃO</span></div><h3 className="text-3xl font-bold text-red-700">{stats.bloqueadas}</h3><p className="text-xs text-red-500 mt-1">Impedidas de sair</p></div>
               <div className="bg-gradient-to-br from-indigo-900 to-slate-800 p-5 rounded-xl shadow-lg text-white flex flex-col justify-between"><p className="text-sm text-indigo-200 font-bold uppercase flex items-center gap-1"><Wallet className="w-4 h-4"/> Economia</p><h3 className="text-3xl font-bold text-emerald-400">R$ {stats.dinheiroMesa.toLocaleString('pt-BR', {maximumFractionDigits:0})}</h3><p className="text-xs text-indigo-300 mt-1">Redução de tributos</p></div>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
              <div className="bg-white rounded-2xl border border-red-100 shadow-lg overflow-hidden">
                <div className="bg-red-50 px-6 py-4 border-b border-red-100 flex justify-between items-center"><h3 className="font-bold text-red-800 flex items-center gap-2"><ShieldAlert className="w-5 h-5"/> Bloqueios Preventivos</h3><span className="text-xs text-red-600 font-bold bg-white px-2 py-1 rounded-full">{stats.bloqueadas} pendentes</span></div>
                {bloqueiosRecentes.length === 0 ? <div className="p-8 text-center text-slate-400"><CheckCircle2 className="w-12 h-12 mx-auto mb-2 text-emerald-200"/><p>Fila limpa!</p></div> : <div className="divide-y divide-red-50">{bloqueiosRecentes.map((item) => (<div key={item.id} className="p-4 hover:bg-red-50/50 transition-colors flex items-start gap-4"><div className="bg-red-100 p-2 rounded-lg flex-shrink-0"><XCircle className="w-5 h-5 text-red-600" /></div><div className="flex-1"><div className="flex justify-between"><h4 className="font-bold text-slate-800 text-sm">{item.erro_tag || 'Erro'}</h4><span className="text-xs text-slate-400 font-mono">#{item.nsu_simulado}</span></div><p className="text-sm text-red-600 font-medium mt-1">{item.erro_motivo}</p><p className="text-xs text-slate-500 mt-2 bg-white border border-slate-100 p-2 rounded"><span className="font-bold text-slate-700">Ação:</span> {item.erro_sugestao}</p></div></div>))}</div>}
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"><div className="bg-slate-50 px-6 py-4 border-b border-slate-100 flex justify-between items-center"><h3 className="font-bold text-slate-700 flex items-center gap-2"><Sparkles className="w-5 h-5 text-indigo-500"/> Oportunidades</h3></div><div className="divide-y divide-slate-50">{oportunidadesRecentes.map((item) => (<div key={item.id} className="p-4 hover:bg-slate-50 transition-colors flex items-center justify-between"><div className="flex items-center gap-3"><div className="bg-emerald-100 p-2 rounded-full"><TrendingDown className="w-4 h-4 text-emerald-600"/></div><div><p className="text-sm font-bold text-slate-700">Redução de ICMS</p><p className="text-xs text-slate-500">{item.cnpj_emitente}</p></div></div><div className="text-right"><span className="block text-emerald-600 font-bold text-sm">+ R$ {Math.abs(item.diferenca).toFixed(2)}</span></div></div>))}</div></div>
            </div>
          </div>
        )}

        {/* CONSULTOR */}
        {currentView === 'consultant' && (
          <div className="animate-fade-in space-y-8">
            <header className="flex items-center gap-4"><div className="bg-purple-100 p-3 rounded-full"><Bot className="w-8 h-8 text-purple-600" /></div><div><h2 className="text-3xl font-bold text-slate-800">NeuroConsultor</h2><p className="text-slate-500">Inteligência Artificial aplicada</p></div></header>
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex gap-4 items-start"><Sparkles className="w-6 h-6 text-purple-500 flex-shrink-0 mt-1" /><div><p className="text-slate-700 text-lg">"Olá! Analisei <b>{stats.totalFila} notas</b>. Veja o que descobri:"</p></div></div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {insights.map((insight, idx) => (
                <div key={idx} className={`p-6 rounded-2xl border shadow-sm ${insight.tipo === 'economia' ? 'bg-emerald-50 border-emerald-100' : insight.tipo === 'alerta' ? 'bg-red-50 border-red-100' : 'bg-blue-50 border-blue-100'}`}>
                  <h3 className="text-xl font-bold mb-2">{insight.titulo}</h3>
                  <p className="text-slate-700 mb-4">{insight.descricao}</p>
                  <div className="bg-white/60 p-4 rounded-lg mb-4"><p className="text-xs font-bold uppercase text-slate-500 mb-1">Impacto</p><p className="font-bold text-slate-800">{insight.impacto}</p></div>
                  <div 
                    className="flex items-center gap-2 text-sm font-medium underline cursor-pointer hover:text-indigo-800"
                    onClick={() => handleInsightClick(insight.tipo)}
                  >
                    {insight.acao} <ArrowRight className="w-4 h-4" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* UPLOAD ZIP */}
        {currentView === 'upload' && (
          <div className="animate-fade-in space-y-8 max-w-4xl mx-auto">
            <header className="text-center"><h2 className="text-3xl font-bold text-slate-800">Auditoria Preventiva (Lote)</h2><p className="text-slate-500">Arraste o arquivo .ZIP do ERP</p></header>
            <div className="bg-white border-2 border-dashed border-slate-300 rounded-xl p-12 text-center hover:border-indigo-500 transition-colors cursor-pointer relative shadow-sm group">
              <input type="file" accept=".xml,.zip" multiple onChange={handleFileUpload} disabled={isProcessing} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"/>
              <div className="flex flex-col items-center gap-4 group-hover:scale-105 transition-transform">{isProcessing ? <Loader2 className="w-16 h-16 text-indigo-600 animate-spin" /> : <Archive className="w-16 h-16 text-indigo-500" />}<span className="text-xl font-medium text-slate-700">{isProcessing ? `Processando Lote... ${progress}%` : "Arraste o ZIP aqui"}</span><p className="text-sm text-slate-400">Até 5.000 notas por arquivo</p></div>
            </div>
            {queue.length > 0 && (<div className="bg-white rounded-xl border shadow-sm overflow-hidden"><div className="bg-slate-50 px-6 py-3 border-b"><span className="font-semibold text-slate-700">Resultado da Prévia ({queue.length})</span></div><div className="max-h-[300px] overflow-y-auto divide-y divide-slate-100">{queue.map((file, idx) => (<div key={idx} className="px-6 py-2 flex justify-between items-center text-sm hover:bg-slate-50"><span className="flex items-center gap-2 text-slate-600 truncate w-1/2"><FileText className="w-4 h-4 text-slate-400"/> {file.name}</span>{file.result?.isValid ? <span className="text-emerald-600 font-bold text-xs bg-emerald-50 px-2 py-1 rounded">OK</span> : <span className="text-red-600 font-bold text-xs bg-red-50 px-2 py-1 rounded">ERRO</span>}</div>))}</div></div>)}
          </div>
        )}

        {/* AUDIT */}
        {currentView === 'audit' && (
          <div className="animate-fade-in space-y-8">
            <header className="flex justify-between items-center">
              <div><h2 className="text-2xl font-bold text-slate-800 text-indigo-700 flex gap-2"><PackageSearch /> Relatório Detalhado</h2></div>
              <button onClick={handleExportExcel} className="flex gap-2 bg-emerald-700 text-white px-4 py-2 rounded-lg text-sm hover:bg-emerald-800 font-bold shadow-sm transition-all"><Download className="w-4 h-4"/> Baixar Relatório Excel</button>
            </header>
            <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
               <div className="overflow-x-auto">
                 <table className="w-full text-sm text-left text-slate-600">
                    <thead className="bg-slate-50 text-xs uppercase font-semibold text-slate-500">
                      <tr><th className="px-6 py-3">Status</th><th className="px-6 py-3">Problema / Info</th><th className="px-6 py-3">Solução</th><th className="px-6 py-3">Ação</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {/* MOSTRA ERROS E ECONOMIA */}
                      {data.filter(i => (!i.status_validacao.includes('APROVADO') && !i.status_validacao.includes('PRONTO')) || i.economia).map((item, index) => {
                        const isError = !item.status_validacao.includes('APROVADO') && !item.status_validacao.includes('PRONTO');
                        return (
                          <tr key={index} className="hover:bg-slate-50">
                            <td className="px-6 py-4">
                              {isError 
                                ? <span className="text-red-700 bg-red-50 px-2 py-1 rounded-full text-xs font-bold border border-red-100">BLOQUEADO</span>
                                : <span className="text-emerald-700 bg-emerald-50 px-2 py-1 rounded-full text-xs font-bold border border-emerald-100">ECONOMIA</span>
                              }
                            </td>
                            <td className="px-6 py-4 font-bold text-slate-700">{item.erro_tag || 'Economia de Tributos'}</td>
                            <td className="px-6 py-4 text-slate-600 font-medium">{item.erro_sugestao || `Redução de R$ ${item.diferenca.toFixed(2)}`}</td>
                            <td className="px-6 py-4"><button onClick={() => setSelectedReport(item)} className="text-indigo-600 font-medium text-xs">Detalhes</button></td>
                          </tr>
                        );
                      })}
                    </tbody>
                 </table>
               </div>
            </div>
          </div>
        )}
      </main>

      {/* MODAL DETALHE */}
      {selectedReport && (<div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in duration-200"><div className="bg-white rounded-xl shadow-2xl w-full max-w-2xl p-8"><h3 className="text-lg font-bold mb-4">Detalhes do Item</h3><p className="mb-4 text-slate-800 font-bold">{selectedReport.erro_motivo || 'Oportunidade de Economia Tributária'}</p><p className="bg-slate-100 p-4 rounded text-slate-700">{selectedReport.erro_sugestao || `Este item está configurado corretamente e gerou uma economia de R$ ${selectedReport.diferenca.toFixed(2)}`}</p><button onClick={() => setSelectedReport(null)} className="mt-6 bg-slate-800 text-white px-4 py-2 rounded w-full">Entendi</button></div></div>)}
    </div>
  );
}

export default App;