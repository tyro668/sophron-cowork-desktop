import type Database from 'better-sqlite3';
import { BUILTIN_LLM_CONFIG_SET_ID } from '../../shared/builtin-llm';
import { decryptSettings } from '../config/settings-encryption';

// Check logical references that SQLite foreign_key_check cannot see. Keep source
// problems visible without deleting or rewriting an incomplete workflow.
export function unresolvedReferences(db: Database.Database, key: Buffer) {
  const ids = (sql: string) => new Set(db.prepare<[], string>(sql).pluck().all());
  const tables = ids('SELECT id FROM data_raw_tables');
  const pipelines = ids('SELECT id FROM data_pipelines');
  const projects = ids('SELECT id FROM projects');
  const scripts = ids('SELECT package_id FROM script_package_versions');
  const nodes = ids('SELECT id FROM data_workflow_nodes');
  const encrypted = db
    .prepare<[], Buffer>("SELECT value FROM app_settings WHERE namespace='models'")
    .pluck()
    .get();
  const models = new Set<string>([BUILTIN_LLM_CONFIG_SET_ID]);
  if (encrypted) {
    const { configSets } = JSON.parse(decryptSettings(key, 'models', encrypted));
    if (Array.isArray(configSets))
      for (const item of configSets) if (typeof item?.id === 'string') models.add(item.id);
  }
  const targets = new Map<string, Set<string>>([
    ['projectId', projects],
    ['pipelineId', pipelines],
    ['packageId', scripts],
    ['modelConfigSetId', models],
    ['tableId', tables],
    ['rawTableId', tables],
    ['sourceRawTableId', tables],
    ['outputResultTableId', tables],
    ['resultTableId', tables],
  ]);
  const issues = new Set<string>();
  const edges = db.prepare<[], { id: string; source_node_id: string; target_node_id: string }>(
    'SELECT id,source_node_id,target_node_id FROM data_workflow_edges'
  );
  for (const edge of edges.iterate()) {
    if (!nodes.has(edge.source_node_id) || !nodes.has(edge.target_node_id))
      issues.add('edge:' + edge.id);
  }
  const references = db.prepare<[], { id: string; field: string; value: string }>(`
    WITH documents(id,body) AS (
      SELECT id,action_graph_json FROM automations
      UNION ALL SELECT id,table_bindings_json FROM automations
      UNION ALL SELECT id,output_bindings_json FROM automations
      UNION ALL SELECT id,config_json FROM data_workflow_nodes
    )
    SELECT d.id,j.key AS field,j.atom AS value FROM documents d,
      json_tree(CASE WHEN json_valid(d.body) THEN d.body END) j WHERE j.type='text'
    UNION ALL SELECT id,'projectId',project_id FROM automations
    UNION ALL SELECT id,'sourceRawTableId',source_raw_table_id FROM data_pipelines
  `);
  for (const { id, field, value } of references.iterate()) {
    const known = targets.get(field);
    if (value && known && !known.has(value)) issues.add(JSON.stringify([id, field, value]));
  }
  return issues;
}
