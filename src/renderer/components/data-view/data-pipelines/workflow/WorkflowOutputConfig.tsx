import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DataGroup, DataResultTable, DataWorkflowNode } from '../../../../types';
import { Info } from 'lucide-react';
import { dataClient } from '../../../../features/data/api/data-client';
import { ResultTableTreeSelect } from '../../result-table-tree-select';
import {
  Cell,
  FormGrid,
  FormScroll,
  GlassCommitTextInput,
  HintRow,
  LabelCell,
  SelectCell,
} from '../../../workflow-forms/shared/FormGrid';
import { GlassOptionMultiSelect } from '../../../workflow-forms/shared/GlassOptionMultiSelect';
import { OUTPUT_GRID_COLUMNS } from '../../../workflow-forms/shared/gridColumns';
import { stringValue } from './workflow-summary';

export function WorkflowOutputConfig({
  node,
  resultTables,
  fieldCompletions = [],
  onNodeChange,
}: {
  node: DataWorkflowNode;
  resultTables: DataResultTable[];
  /** Upstream fields, offered as business-key options. */
  fieldCompletions?: string[];
  onNodeChange: (updater: (node: DataWorkflowNode) => DataWorkflowNode) => void;
}) {
  const { t } = useTranslation();
  const [groups, setGroups] = useState<DataGroup[]>([]);
  useEffect(() => {
    if (!dataClient.isAvailable() || !dataClient.has('listGroups')) return;
    let cancelled = false;
    void dataClient
      .listGroups('result')
      .then((next) => {
        if (!cancelled) setGroups(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const selectedOutputRawTableId =
    stringValue(node.config.outputResultTableId) || stringValue(node.config.resultTableId);
  const configuredStrategy = stringValue(node.config.outputStrategy);
  const strategy =
    configuredStrategy === 'auto' || configuredStrategy === 'existing'
      ? configuredStrategy
      : selectedOutputRawTableId
        ? 'existing'
        : 'auto';
  const autoResultTableName =
    stringValue(node.config.resultTableName) || stringValue(node.config.table);
  const mode = stringValue(node.config.mode, 'replace');
  const schemaPolicy = stringValue(node.config.schemaPolicy, 'extend');
  const mergeKeys = Array.isArray(node.config.mergeKeys)
    ? node.config.mergeKeys.map((key) => String(key))
    : [];
  const availableResultTables = resultTables.filter(
    (resultTable) =>
      resultTable.relatedPipelineNames.length === 0 || resultTable.id === selectedOutputRawTableId
  );

  const updateOutputConfig = useCallback(
    (updater: (config: Record<string, unknown>) => Record<string, unknown>) => {
      onNodeChange((current) => ({
        ...current,
        config: updater(current.config),
        updatedAt: Date.now(),
      }));
    },
    [onNodeChange]
  );

  const handleStrategyChange = useCallback(
    (nextStrategy: string) => {
      updateOutputConfig((config) => {
        const nextConfig: Record<string, unknown> = {
          ...config,
          outputStrategy: nextStrategy,
          destination: 'duckdb_table',
          mode: stringValue(config.mode, 'replace'),
        };
        if (nextStrategy === 'auto') {
          delete nextConfig.outputResultTableId;
          delete nextConfig.resultTableId;
          delete nextConfig.table;
          return nextConfig;
        }

        const selected =
          availableResultTables.find(
            (resultTable) => resultTable.id === selectedOutputRawTableId
          ) ?? availableResultTables[0];
        if (selected) {
          nextConfig.outputResultTableId = selected.id;
          nextConfig.table = selected.tableName;
          nextConfig.resultTableName = selected.name;
        } else {
          delete nextConfig.outputResultTableId;
          delete nextConfig.resultTableId;
        }
        return nextConfig;
      });
    },
    [availableResultTables, selectedOutputRawTableId, updateOutputConfig]
  );

  const handleAutoTableNameChange = useCallback(
    (tableName: string) => {
      updateOutputConfig((config) => {
        const nextConfig: Record<string, unknown> = {
          ...config,
          outputStrategy: 'auto',
          destination: 'duckdb_table',
          mode: stringValue(config.mode, 'replace'),
          resultTableName: tableName,
        };
        delete nextConfig.resultTableId;
        delete nextConfig.table;
        return nextConfig;
      });
    },
    [updateOutputConfig]
  );

  const handleModeChange = useCallback(
    (nextMode: string) => {
      updateOutputConfig((config) => {
        const nextConfig: Record<string, unknown> = { ...config, mode: nextMode };
        if (nextMode !== 'merge') delete nextConfig.mergeKeys;
        return nextConfig;
      });
    },
    [updateOutputConfig]
  );

  const handleMergeKeysChange = useCallback(
    (keys: string[]) => {
      updateOutputConfig((config) => ({
        ...config,
        mergeKeys: keys
          .map((key) =>
            key
              .trim()
              .replace(/^\[|\]$/g, '')
              .replace(/^`|`$/g, '')
          )
          .filter((key) => key.length > 0),
      }));
    },
    [updateOutputConfig]
  );

  const handleSchemaPolicyChange = useCallback(
    (nextPolicy: string) => {
      updateOutputConfig((config) => ({
        ...config,
        schemaPolicy: nextPolicy === 'extend' ? undefined : nextPolicy,
      }));
    },
    [updateOutputConfig]
  );

  const handleResultTableChange = useCallback(
    (outputResultTableId: string) => {
      updateOutputConfig((config) => {
        const selectedResultTable = resultTables.find(
          (resultTable) => resultTable.id === outputResultTableId
        );
        const nextConfig: Record<string, unknown> = {
          ...config,
          outputStrategy: 'existing',
          destination: 'duckdb_table',
          mode: stringValue(config.mode, 'replace'),
        };
        if (selectedResultTable) {
          nextConfig.outputResultTableId = selectedResultTable.id;
          nextConfig.table = selectedResultTable.tableName;
          nextConfig.resultTableName = selectedResultTable.name;
        } else {
          delete nextConfig.outputResultTableId;
          delete nextConfig.resultTableId;
        }
        return nextConfig;
      });
    },
    [resultTables, updateOutputConfig]
  );

  const showSchemaPolicy = mode === 'append' || mode === 'merge';
  const tableLabel =
    strategy === 'auto'
      ? autoResultTableName || t('data.workflow.autoResultTable')
      : availableResultTables.find((item) => item.id === selectedOutputRawTableId)?.name ||
        (selectedOutputRawTableId &&
          (stringValue(node.config.resultTableName) || selectedOutputRawTableId)) ||
        t('data.workflow.noAvailableResultTables');
  const summaryParts = [
    mode === 'merge'
      ? t('data.workflow.outputSummary.mode.merge', {
          keys: mergeKeys.length > 0 ? mergeKeys.join('、') : '—',
        })
      : t(`data.workflow.outputSummary.mode.${mode}`),
    showSchemaPolicy ? t(`data.workflow.outputSummary.policy.${schemaPolicy}`) : '',
  ].filter(Boolean);

  return (
    <FormScroll>
      <FormGrid columns={OUTPUT_GRID_COLUMNS} testId="output-form-grid">
        <LabelCell>{t('data.workflow.outputStrategy')}</LabelCell>
        <SelectCell
          value={strategy}
          onChange={handleStrategyChange}
          span={2}
          options={(['auto', 'existing'] as const).map((value) => ({
            value,
            label: t(`data.workflow.values.outputStrategies.${value}`),
            description: t(`data.workflow.outputStrategyTips.${value}`),
          }))}
          ariaLabel={t('data.workflow.outputStrategy')}
        />
        <Cell span={3} v={['blank']} />

        {strategy === 'auto' ? (
          <>
            <LabelCell required>{t('data.workflow.resultTableName')}</LabelCell>
            <Cell span={5} v={['ctl', !autoResultTableName.trim() && 'err']}>
              <GlassCommitTextInput
                value={autoResultTableName}
                onCommit={(value) => handleAutoTableNameChange(value.trim())}
                placeholder={t('data.workflow.autoResultTable')}
                ariaLabel={t('data.workflow.resultTableName')}
                ariaInvalid={!autoResultTableName.trim()}
                className="h-full w-full px-2.5 text-[13px]"
              />
            </Cell>
          </>
        ) : (
          <>
            <LabelCell required>{t('data.workflow.resultTable')}</LabelCell>
            <Cell span={5} v={['ctl']}>
              <ResultTableTreeSelect
                ariaLabel={t('data.workflow.resultTable')}
                value={selectedOutputRawTableId}
                resultTables={availableResultTables}
                groups={groups}
                placeholder={t('data.workflow.noAvailableResultTables')}
                disabled={!selectedOutputRawTableId && availableResultTables.length === 0}
                fallbackLabel={
                  selectedOutputRawTableId &&
                  !availableResultTables.some(
                    (resultTable) => resultTable.id === selectedOutputRawTableId
                  )
                    ? stringValue(node.config.resultTableName) || selectedOutputRawTableId
                    : undefined
                }
                onValueChange={handleResultTableChange}
              />
            </Cell>
          </>
        )}

        <LabelCell>{t('data.workflow.outputMode')}</LabelCell>
        <SelectCell
          value={mode}
          onChange={handleModeChange}
          span={2}
          options={(['replace', 'append', 'error_if_exists', 'merge'] as const).map((value) => ({
            value,
            label: t(`data.workflow.values.outputModes.${value}`),
            description: t(`data.workflow.outputModeTips.${value}`),
          }))}
          ariaLabel={t('data.workflow.outputMode')}
        />
        <Cell span={3} v={['blank']} />

        {mode === 'merge' ? (
          <>
            <LabelCell required>{t('data.workflow.mergeKeys')}</LabelCell>
            <Cell span={5} v={['ctl', 'chips', mergeKeys.length === 0 && 'err']}>
              <GlassOptionMultiSelect
                options={[...new Set([...fieldCompletions, ...mergeKeys])]}
                selected={mergeKeys}
                onChange={handleMergeKeysChange}
                placeholder={t('data.workflow.mergeKeysPick')}
                maxHeight="300px"
              />
            </Cell>
          </>
        ) : null}

        {showSchemaPolicy ? (
          <>
            <LabelCell>{t('data.workflow.schemaPolicy')}</LabelCell>
            <SelectCell
              value={schemaPolicy}
              onChange={handleSchemaPolicyChange}
              span={2}
              options={(['extend', 'strict', 'ignore'] as const).map((value) => ({
                value,
                label: t(`data.workflow.values.schemaPolicies.${value}`),
                description: t(`data.workflow.schemaPolicyTips.${value}`),
              }))}
              ariaLabel={t('data.workflow.schemaPolicy')}
            />
            <Cell span={3} v={['blank']} />
          </>
        ) : null}

        <HintRow span={6}>
          <Info className="opg-ic h-3.5 w-3.5" />
          <span className="min-w-0 truncate">
            {t('data.workflow.outputSummary.prefix')}
            <b className="font-medium text-text-secondary">{tableLabel}</b>
            {' · '}
            {summaryParts.join('，')}
          </span>
        </HintRow>
      </FormGrid>
    </FormScroll>
  );
}
