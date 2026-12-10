<script setup lang="ts">
import { SCRIPT_TEMA_GESTAO } from '~~/shared/tema-gestao'
import { RECURSOS_DO_PORTAL } from '~~/shared/utils/portal-entrada'

/**
 * As telas de acesso da Área do Cliente sobre o `AuthShell`: o lado esquerdo
 * explica o portal para quem chega pelo convite.
 *
 * Mesmo tema do layout `portal` (`tema="gestao"`), com o script que pinta o
 * escuro antes do primeiro quadro: quem escolheu o tema escuro dentro do
 * portal e saiu não pode ser recebido por uma tela de login branca. O script
 * mora aqui, e não em cada página, porque login, recuperar e definir senha
 * passam por esta moldura e as três precisam dele.
 */
useHead({ script: [{ innerHTML: SCRIPT_TEMA_GESTAO, tagPosition: 'head' }] })
</script>

<template>
  <AuthShell tema="gestao" marca="Área do Cliente" :recursos="RECURSOS_DO_PORTAL">
    <template #titulo>Seu aluguel em dia, <em>sem precisar ligar</em> para a imobiliária</template>
    <template #texto>
      Contratos, boletos, vistorias e extratos num lugar só, no celular ou no
      computador, a qualquer hora.
    </template>
    <slot />
  </AuthShell>
</template>
