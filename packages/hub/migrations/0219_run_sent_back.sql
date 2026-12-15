-- What a stop last sent a session back for (VAN-3131): where its own pieces stood. A stop sends it back once for each such place, so a session that can do nothing from where it runs is not sent back in a loop.
alter table runs add column sent_back text;
