<?php
/**
 * Clean up plugin data on uninstall.
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

delete_option( 'cab_options' );
delete_option( 'cab_skills' );
delete_transient( 'cab_license_status' );

// Remove knowledge entries.
$cab_posts = get_posts( array(
	'post_type'      => 'cab_knowledge',
	'post_status'    => 'any',
	'posts_per_page' => -1,
	'fields'         => 'ids',
) );
foreach ( $cab_posts as $cab_post_id ) {
	wp_delete_post( $cab_post_id, true );
}

// Remove rate-limit transients.
global $wpdb;
$wpdb->query( "DELETE FROM {$wpdb->options} WHERE option_name LIKE '\_transient\_cab\_rl\_%' OR option_name LIKE '\_transient\_timeout\_cab\_rl\_%'" ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
