<script>
  import { Icon } from '@lucide/svelte'
  const props = $props()

  /** @type {import('@lucide/svelte').LucideIconNode[]} */
  const iconNode = [
    ['path', { d: 'M8.5 21.5v-3.2c0-1.3.4-2.1 1.2-2.8C5.6 15 3.6 13.3 3.6 9.8c0-1.7.6-3.1 1.7-4.2C4.9 4.3 5 2.9 5.5 1.8c1.6.3 3 1 4.1 2.2a13 13 0 0 1 4.8 0c1.1-1.2 2.5-1.9 4.1-2.2.5 1.1.6 2.5.2 3.8 1.1 1.1 1.7 2.5 1.7 4.2 0 3.5-2 5.2-6.1 5.7.8.7 1.2 1.5 1.2 2.8v3.2' }],
    ['path', { d: 'M8.5 18.5c-2.1.7-3.6.3-4.5-1.1-.6-1.1-1.2-1.8-2.2-1.8' }]
  ]
</script>

<Icon {...props} icon={{ name: 'github', node: iconNode }} />
