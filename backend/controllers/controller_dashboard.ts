import Database, { iDatabase } from "../connections/dbconn.js";
import { iresdata } from "./interface_controllers.js";
import { Request, Response } from "express";
import { applyControllerError } from "../utils/controllerError.js";
import settings from "../utils/settings.js";
import { buildPdfBrandHeaderStack } from "../utils/pdfBrandHeader.js";
import pdfMake from "pdfmake/build/pdfmake.js";
import pdfFonts from "pdfmake/build/vfs_fonts.js";

pdfMake.addVirtualFileSystem(pdfFonts);

// Controla o CRUD de Dashboard mantendo o contrato padrao das respostas HTTP.
export default class Controller_Dashboard {

    private static async buildPdfBuffer(docDefinition: object): Promise<Buffer> {
        const pdfDocument = pdfMake.createPdf(docDefinition);
        const pdfBlob = await pdfDocument.getBlob();
        const pdfArrayBuffer = await pdfBlob.arrayBuffer();

        return Buffer.from(pdfArrayBuffer);
    }

    private static validarPeriodo(req: Request): { ano: number, mes: number } {
        const ano = Number(req.params.ano) || 0;
        const mes = Number(req.params.mes) || 0;

        if (!ano) {
            const error = new Error('Ano não fornecido.');
            error.statusCode = 400;
            throw error;
        }

        if (!mes) {
            const error = new Error('Mes não fornecido.');
            error.statusCode = 400;
            throw error;
        }

        if (ano < 2000) {
            const error = new Error('Ano inválido.');
            error.statusCode = 400;
            throw error;
        }

        if (mes < 1 || mes > 12) {
            const error = new Error('Mes inválido.');
            error.statusCode = 400;
            throw error;
        }

        return { ano, mes };
    }

    static async Listar(req: Request, res: Response) {

        // Inicializa infraestrutura da requisicao e o envelope padrao da resposta.
        const db: iDatabase = new Database();

        const resdata: iresdata = {
            err: 0,
            msg: '',
            status: 200,
            data: {}
        }

        try {

            await db.Connect();

            const ano: number = Number(req.params.ano) || 0;
            const mes: number = Number(req.params.mes) || 0;

            if (!ano || ano === 0) {
                const error = new Error('Ano não fornecido.');
                error.statusCode = 400;
                throw error;
            }

            if (!mes || mes === 0) {
                const error = new Error('Mes não fornecido.');
                error.statusCode = 400;
                throw error;
            }

            if (ano < 2000) {
                const error = new Error('Ano inválido.');
                error.statusCode = 400;
                throw error;
            }

            if (mes < 1 || mes > 12) {
                const error = new Error('Mes inválido.');
                error.statusCode = 400;
                throw error;
            }

            const local_id_ddu: number = settings.local_id || 0;

            /***************************************************
             * Atendimentos por Hemoderivados
            ****************************************************/
            const query_devivados: string = "SELECT * FROM vw_atendimentos_hemoderivados WHERE ano = :ano AND mes = :mes";

            const [hemoderivados] = await db.connection.query(query_devivados, { ano, mes });


            /***************************************************
             * Tota de Atendimentos por tipo fator
             * med_diag_id = 1 -> Hemofilia A
             * med_diag_id = 2 -> Hemofilia B
             * med_diag_id = 3 -> Von Willebrand
            ****************************************************/
            const query_total_tipo_fator = `SELECT
	                                            COUNT(CASE WHEN m.med_recombinante = 'S' AND m.med_diag_id = 1 THEN r.req_id END) AS fator_recombinante,
                                                COUNT(CASE WHEN m.med_recombinante = 'N' AND m.med_diag_id = 1 THEN r.req_id  END) AS fator_plasmatico,
	                                            COUNT(CASE WHEN m.med_diag_id = 2 THEN r.req_id  END) AS fator_ix,
	                                            COUNT(CASE WHEN m.med_diag_id = 3 THEN r.req_id  END) AS von_willebrand
                                            FROM tb_requisicoes r
                                                LEFT JOIN tb_itens_requisicoes ir ON ir.ite_req_id = r.req_id
                                                LEFT JOIN tb_medicamentos m ON m.med_id = ir.ite_med_id
                                            WHERE m.med_tipo_codigo = 'FT' AND (YEAR(r.req_date) = :ano AND MONTH(r.req_date) = :mes)`

            const [total_tipo_fator] = await db.connection.query(query_total_tipo_fator, { ano, mes });

            /***************************************************
             * Atendimentos Gaucher
            ****************************************************/
            const query_gaucher: string = "SELECT * FROM vw_atendimentos_gaucher WHERE ano = :ano AND mes = :mes";

            const [gaucher] = await db.connection.query(query_gaucher, { ano, mes });

            /***************************************************
             * Dispensação de Fator por Frascos
            ****************************************************/
            const query_frascos: string = `SELECT
                                            YEAR(r.req_date) AS ano,
                                            MONTH(r.req_date) AS mes,
                                            (
                                                CASE
                                                    WHEN (l.local_tipo = 'INT') THEN
                                                        'Hemocentro'
                                                    WHEN ((l.local_tipo = 'EXT') AND (l.local_id <> :local_id_ddu)) THEN
                                                        'Hospitalar'
                                                    WHEN ((l.local_tipo = 'EXT') AND (l.local_id = :local_id_ddu)) THEN
                                                        'DDU'
                                                    ELSE
                                                        'Não Identificado'
                                                END
                                            ) AS Local,
                                            sum(ir.ite_qtde) AS qtde
                                        FROM
                                            (
                                                (tb_itens_requisicoes ir LEFT JOIN tb_requisicoes r ON (r.req_id = ir.ite_req_id))
                                                LEFT JOIN tb_locais l ON (l.local_id = r.req_local_id)
                                            )
                                        WHERE 
                                            YEAR(r.req_date) = :ano 
                                            AND MONTH(r.req_date) = :mes
                                        GROUP BY
                                            YEAR(r.req_date),
                                            MONTH(r.req_date),
                                            Local`;

            const [frascos] = await db.connection.query(query_frascos, { ano, mes, local_id_ddu });

            /***************************************************
            * Total de Frascos Dispensados por mes
            ****************************************************/
            const query_frascos_total: string = `SELECT b.bona_codigo,b.bona_descr,SUM(ir.ite_qtde) as frascos
                                                 FROM tb_itens_requisicoes ir
                                                  LEFT JOIN tb_medicamentos m ON m.med_id = ir.ite_med_id
                                                  LEFT JOIN tb_requisicoes r ON r.req_id = ir.ite_req_id
                                                  LEFT JOIN tb_boname b ON b.bona_codigo = m.med_bona_codigo
                                                 WHERE (YEAR(r.req_date) = :ano AND MONTH(req_date) = :mes) AND m.med_tipo_codigo = 'FT'
                                                 GROUP BY b.bona_codigo,b.bona_descr`

            const [total_frascos] = await db.connection.query(query_frascos_total, { ano, mes });

            /***************************************************
             * Atendimentos a Hemofilicos
            ****************************************************/
            const query_hemofilicos: string = `SELECT
                                                YEAR(r.req_date) AS ano,
                                                MONTH(r.req_date) AS mes,
                                                (
                                                    CASE
                                                        WHEN (l.local_tipo = 'INT') THEN
                                                            'Hemocentro'
                                                        WHEN ((l.local_tipo = 'EXT') AND (l.local_id = :local_id_ddu)) THEN
                                                            'DDU'
                                                        WHEN ((l.local_tipo = 'EXT') AND (l.local_id <> :local_id_ddu)) THEN
                                                            'Hospitalar'
                                                    END
                                                ) AS local,
                                                count(r.req_id) AS atendimentos
                                            FROM
                                                (tb_requisicoes r LEFT JOIN tb_locais l ON ((l.local_id = r.req_local_id)))
                                            WHERE 
                                                YEAR(r.req_date) = :ano 
                                                AND MONTH(r.req_date) = :mes
                                            GROUP BY
                                                YEAR(r.req_date),
                                                MONTH(r.req_date),
                                                local`;

            const [hemnofilicos] = await db.connection.query(query_hemofilicos, { ano, mes, local_id_ddu });

            /**************************************************
            * Relatorio Boname
            ***************************************************/
            const query_boname = `SELECT b.bona_codigo,b.bona_descr, 
                                    (SELECT COALESCE(SUM(i.ite_ent_qtde),0) 
                                     FROM tb_itens_entradas i 
                                     LEFT JOIN tb_medicamentos m ON m.med_id = i.ite_ent_med_id
                                     LEFT JOIN tb_entradas en ON en.ent_id = i.ite_ent_id
                                     WHERE m.med_bona_codigo = b.bona_codigo AND YEAR(en.ent_date) = :ano AND MONTH(en.ent_date) = :mes) as entrada,
                                     
                                    (SELECT COALESCE(SUM(e.est_saldo_disponivel),0) + COALESCE(SUM(e.est_saldo_bloqueado),0) FROM tb_estoque e
                                        LEFT JOIN tb_medicamentos m ON m.med_id = e.est_med_id
                                        WHERE m.med_bona_codigo = b.bona_codigo) as estoque,
                                     
                                    (SELECT COALESCE(SUM(ir.ite_qtde),0) FROM tb_itens_requisicoes ir 
                                       LEFT JOIN tb_medicamentos m ON m.med_id = ir.ite_med_id
                                       LEFT JOIN tb_requisicoes r ON r.req_id = ir.ite_req_id
                                       WHERE m.med_bona_codigo = b.bona_codigo AND YEAR(r.req_date) = :ano AND MONTH(req_date) = :mes ) as saida
                                   FROM tb_boname b`

            const [boname] = await db.connection.query(query_boname, { ano, mes });

            resdata.data.atendimentos_hemofilicos = hemnofilicos;
            resdata.data.atendimentos_gaucer = gaucher;
            resdata.data.dispensa_fatores_frascos = frascos;
            resdata.data.atendimentos_hemoderivados = hemoderivados;
            resdata.data.dispensa_frascos_total = total_frascos;
            resdata.data.relatorio_boname = boname;
            resdata.data.total_tipo_fator = total_tipo_fator;

        } catch (error: any) {
            applyControllerError(resdata, error, 'Controller Dashboard');
        }

        void await db.Disconnect();

        res.status(resdata.status).json(resdata);

    }

    static async ImprimirMovimentacaoBoname(req: Request, res: Response) {

        const db: iDatabase = new Database();

        try {
            const { ano, mes } = Controller_Dashboard.validarPeriodo(req);

            await db.Connect();

            const query = `SELECT b.bona_codigo, b.bona_descr,
                                    (SELECT COALESCE(SUM(i.ite_ent_qtde), 0)
                                     FROM tb_itens_entradas i
                                     LEFT JOIN tb_medicamentos m ON m.med_id = i.ite_ent_med_id
                                     LEFT JOIN tb_entradas en ON en.ent_id = i.ite_ent_id
                                     WHERE m.med_bona_codigo = b.bona_codigo
                                       AND YEAR(en.ent_date) = :ano
                                       AND MONTH(en.ent_date) = :mes) AS entrada,
                                    (SELECT COALESCE(SUM(e.est_saldo_disponivel), 0)
                                          + COALESCE(SUM(e.est_saldo_bloqueado), 0)
                                     FROM tb_estoque e
                                     LEFT JOIN tb_medicamentos m ON m.med_id = e.est_med_id
                                     WHERE m.med_bona_codigo = b.bona_codigo) AS estoque,
                                    (SELECT COALESCE(SUM(ir.ite_qtde), 0)
                                     FROM tb_itens_requisicoes ir
                                     LEFT JOIN tb_medicamentos m ON m.med_id = ir.ite_med_id
                                     LEFT JOIN tb_requisicoes r ON r.req_id = ir.ite_req_id
                                     WHERE m.med_bona_codigo = b.bona_codigo
                                       AND YEAR(r.req_date) = :ano
                                       AND MONTH(r.req_date) = :mes) AS saida
                               FROM tb_boname b
                              ORDER BY b.bona_codigo`;

            const [rows] = await db.connection.query(query, { ano, mes });
            const registros = rows as Array<{
                bona_codigo: string | null;
                bona_descr: string | null;
                entrada: number | null;
                saida: number | null;
                estoque: number | null;
            }>;
            const pesq = typeof req.query.pesq === 'string' ? req.query.pesq.trim().toLocaleLowerCase('pt-BR') : '';
            const filtro = typeof req.query.filtro === 'string' ? req.query.filtro : 'all';
            const registrosFiltrados = registros.filter((item) => {
                const correspondeBusca = !pesq || pesq === '*' || `${item.bona_codigo || ''} ${item.bona_descr || ''}`.toLocaleLowerCase('pt-BR').includes(pesq);
                const correspondeFiltro = filtro === 'entrada'
                    ? Number(item.entrada || 0) > 0
                    : filtro === 'saida'
                        ? Number(item.saida || 0) > 0
                        : filtro === 'estoque'
                            ? Number(item.estoque || 0) > 0
                            : true;

                return correspondeBusca && correspondeFiltro;
            });
            const totalEntrada = registrosFiltrados.reduce((total, item) => total + Number(item.entrada || 0), 0);
            const totalSaida = registrosFiltrados.reduce((total, item) => total + Number(item.saida || 0), 0);
            const totalEstoque = registrosFiltrados.reduce((total, item) => total + Number(item.estoque || 0), 0);
            const mesReferencia = new Date(ano, mes - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
            const emitidoEm = new Date().toLocaleString('pt-BR', { timeZone: 'America/Maceio' });
            const pageContentWidth = 842 - 24 * 2;

            const docDefinition = {
                info: {
                    title: 'Relatorio de Movimentacao Boname',
                    author: 'Farmacia Ambulatorial',
                    subject: `Movimentacao Boname de ${mesReferencia}`,
                },
                pageSize: 'A4',
                pageOrientation: 'landscape',
                pageMargins: [24, 96, 24, 42],
                header: (currentPage: number, pageCount: number) => ({
                    margin: [24, 18, 24, 0],
                    stack: [...buildPdfBrandHeaderStack({
                        contentWidth: pageContentWidth,
                        currentPage,
                        pageCount,
                        title: 'Relatorio de Movimentacao Boname',
                        subtitle: `Entradas, saidas e estoque por item · Referencia: ${mesReferencia}`,
                    })],
                }),
                footer: (currentPage: number, pageCount: number) => ({
                    margin: [24, 0, 24, 14],
                    columns: [
                        { text: 'Sistema de Farmacia Ambulatorial', style: 'footerMeta' },
                        { text: `Emitido em ${emitidoEm}`, style: 'footerMeta', alignment: 'center' },
                        { text: `Pagina ${currentPage}/${pageCount}`, style: 'footerMeta', alignment: 'right' },
                    ],
                }),
                content: [
                    {
                        margin: [0, 0, 0, 14],
                        table: {
                            widths: ['*', '*', '*', 196],
                            body: [[
                                { stack: [{ text: 'Periodo de referencia', style: 'metricLabel' }, { text: mesReferencia, style: 'metricValue', margin: [0, 3, 0, 0] }] },
                                { stack: [{ text: 'Total de entradas', style: 'metricLabel' }, { text: String(totalEntrada), style: 'metricValue', color: '#0f766e', margin: [0, 3, 0, 0] }] },
                                { stack: [{ text: 'Total de saidas', style: 'metricLabel' }, { text: String(totalSaida), style: 'metricValue', color: '#b45309', margin: [0, 3, 0, 0] }] },
                                { stack: [{ text: 'Estoque atual consolidado', style: 'metricLabel' }, { text: String(totalEstoque), style: 'metricValue', color: '#174a5a', margin: [0, 3, 0, 0] }] },
                            ]],
                        },
                        layout: {
                            fillColor: () => '#f8fbfc',
                            hLineColor: () => '#dce7ef',
                            vLineColor: () => '#dce7ef',
                            hLineWidth: () => 1,
                            vLineWidth: () => 1,
                            paddingLeft: () => 12,
                            paddingRight: () => 12,
                            paddingTop: () => 12,
                            paddingBottom: () => 12,
                        },
                    },
                    {
                        table: {
                            headerRows: 1,
                            widths: [90, '*', 110, 110, 140],
                            body: [
                                [
                                    { text: 'CODIGO', style: 'tableHeader' },
                                    { text: 'DESCRICAO', style: 'tableHeader' },
                                    { text: 'ENTRADA', style: 'tableHeader' },
                                    { text: 'SAIDA', style: 'tableHeader' },
                                    { text: 'ESTOQUE / SALDO', style: 'tableHeader' },
                                ],
                                ...registrosFiltrados.map((item) => ([
                                    { text: item.bona_codigo || '', style: 'tableCellStrong' },
                                    { text: item.bona_descr || '', style: 'tableCell' },
                                    { text: String(item.entrada || 0), style: 'tableCellNumber' },
                                    { text: String(item.saida || 0), style: 'tableCellNumber' },
                                    { text: String(item.estoque || 0), style: 'tableCellNumberStrong' },
                                ])),
                            ],
                        },
                        layout: {
                            fillColor: (rowIndex: number) => rowIndex === 0 ? '#174a5a' : rowIndex % 2 === 0 ? '#f7fafc' : '#ffffff',
                            hLineWidth: (index: number) => index === 0 ? 0 : 1,
                            vLineWidth: () => 0,
                            hLineColor: (index: number) => index === 1 ? '#174a5a' : '#dce7ef',
                            paddingLeft: () => 10,
                            paddingRight: () => 10,
                            paddingTop: (index: number) => index === 0 ? 9 : 7,
                            paddingBottom: (index: number) => index === 0 ? 9 : 7,
                        },
                    },
                ],
                defaultStyle: { font: 'Roboto', fontSize: 9, color: '#1f2937' },
                styles: {
                    reportTitle: { bold: true, fontSize: 18, color: '#0f172a' },
                    reportSubtitle: { fontSize: 9, color: '#64748b' },
                    headerBadge: { fontSize: 8, bold: true, color: '#174a5a', fillColor: '#e6f4f1', alignment: 'right' },
                    headerMeta: { fontSize: 9, color: '#475569' },
                    metricLabel: { fontSize: 8, bold: true, color: '#64748b' },
                    metricValue: { fontSize: 14, bold: true, color: '#0f172a' },
                    tableHeader: { bold: true, fontSize: 8, alignment: 'center', color: '#ffffff' },
                    tableCell: { fontSize: 8.5, color: '#1f2937' },
                    tableCellStrong: { fontSize: 8.5, bold: true, color: '#0f172a' },
                    tableCellNumber: { fontSize: 8.5, alignment: 'right', color: '#334155' },
                    tableCellNumberStrong: { fontSize: 8.5, bold: true, alignment: 'right', color: '#174a5a' },
                    footerMeta: { fontSize: 8, color: '#64748b' },
                },
            };

            const pdfBuffer = await Controller_Dashboard.buildPdfBuffer(docDefinition);
            const filename = `relatorio-movimentacao-boname-${ano}-${String(mes).padStart(2, '0')}.pdf`;

            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
            res.status(200).send(pdfBuffer);
        } catch (error: any) {
            const resdata: iresdata = { err: 0, msg: '', status: 200, data: {} };
            applyControllerError(resdata, error, 'Controller Dashboard');
            res.status(resdata.status).json(resdata);
        }

        await db.Disconnect();
    }

}
